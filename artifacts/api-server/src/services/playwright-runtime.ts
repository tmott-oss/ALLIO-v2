import {
  chromium,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
} from 'playwright';
import {
  checkPlaywrightCircuit,
  recordPlaywrightFailure,
  recordPlaywrightSuccess,
  type CircuitState,
} from './playwright-circuit-breaker';
import {
  registerPlaywrightProcess,
  unregisterPlaywrightProcess,
} from './playwright-process-registry';

const DEFAULT_LAUNCH_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
];

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const DEFAULT_HARD_TIMEOUT_MS = 5 * 60 * 1000;
const POST_CLOSE_KILL_DELAY_MS = 200;

export interface WithPlaywrightSessionOptions {
  /**
   * Canonical agent ID used for circuit-breaker bookkeeping AND log prefixes.
   * Must match a value that `checkPlaywrightCircuit` understands (typically
   * one of the PLAYWRIGHT_CANONICAL constants).
   */
  agentId: string;
  /**
   * Optional scheduler task ID used by the PID registry so external callers
   * (timeout watchdogs) can hard-kill all browser processes for a stuck task.
   */
  taskId?: string;
  /** Hard timeout that triggers a forced browser kill. Default 5 min. */
  hardTimeoutMs?: number;
  /** Custom launch args; defaults are the no-sandbox/dev-shm trio. */
  launchArgs?: string[];
  /** Pass-through to BrowserContext options. */
  contextOptions?: BrowserContextOptions;
  /** Convenience: storage-state path for the BrowserContext. */
  storageStatePath?: string;
  /** Convenience: user-agent string for the BrowserContext. */
  userAgent?: string;
  /**
   * If true, do not consult or record circuit-breaker state. Use for
   * preflight pings (e.g. `checkBrowserLaunchable`) or one-off scripts that
   * shouldn't influence the breaker.
   */
  skipCircuitBreaker?: boolean;
}

export class PlaywrightCircuitOpenError extends Error {
  readonly agentId: string;
  readonly state: CircuitState;
  constructor(agentId: string, state: CircuitState) {
    super(
      `Playwright circuit OPEN for ${agentId}: ${
        state.reason ?? 'cooling down'
      }${state.pausedUntil ? ` (until ${state.pausedUntil.toISOString()})` : ''}`,
    );
    this.name = 'PlaywrightCircuitOpenError';
    this.agentId = agentId;
    this.state = state;
  }
}

function browserPid(b: Browser | null): number | undefined {
  const proc = (b as unknown as { process?: () => { pid?: number } | null })?.process?.();
  return proc?.pid;
}

/**
 * Single-source-of-truth wrapper for every Playwright/Puppeteer agent.
 *
 * Owns:
 *   - Circuit-breaker pre-check (skips run if OPEN, throws PlaywrightCircuitOpenError)
 *   - chromium.launch with safe default args
 *   - PID registration in the process registry (so the scheduler can SIGKILL on
 *     external timeouts)
 *   - Hard-kill watchdog timer (forces process kill if inner code hangs past
 *     hardTimeoutMs)
 *   - BrowserContext creation (with optional storage state / UA)
 *   - Success/failure recording on the circuit breaker
 *   - Guaranteed cleanup: clear timer, close context+browser, polled
 *     belt-and-suspenders SIGKILL on the chromium PID, unregister the PID
 *
 * Callers receive `{ browser, context }` and only have to worry about the
 * actual automation logic.
 */
export async function withPlaywrightSession<T>(
  opts: WithPlaywrightSessionOptions,
  fn: (ctx: { browser: Browser; context: BrowserContext }) => Promise<T>,
): Promise<T> {
  const {
    agentId,
    taskId,
    hardTimeoutMs = DEFAULT_HARD_TIMEOUT_MS,
    launchArgs = DEFAULT_LAUNCH_ARGS,
    skipCircuitBreaker = false,
  } = opts;

  // 1. Circuit breaker pre-check
  if (!skipCircuitBreaker) {
    try {
      const state = await checkPlaywrightCircuit(agentId);
      if (state.open) {
        throw new PlaywrightCircuitOpenError(agentId, state);
      }
    } catch (e) {
      if (e instanceof PlaywrightCircuitOpenError) throw e;
      // Breaker check failures (DB hiccup, etc.) must NOT block automation —
      // surface and continue.
      console.warn(
        `[${agentId}] Circuit-breaker check failed (continuing): ${
          (e as Error)?.message ?? e
        }`,
      );
    }
  }

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let killTimer: NodeJS.Timeout | null = null;
  let pid: number | undefined;
  let succeeded = false;

  try {
    // 2. Launch + PID register
    browser = await chromium.launch({ headless: true, args: launchArgs });
    pid = browserPid(browser);
    if (taskId) registerPlaywrightProcess(taskId, pid);

    // 3. Hard-kill watchdog
    killTimer = setTimeout(async () => {
      console.error(
        `[${agentId}] Hard timeout (${hardTimeoutMs}ms) exceeded — force killing browser pid=${pid}`,
      );
      try { await context?.close(); } catch {}
      try { await browser?.close(); } catch {}
      try { if (pid) process.kill(pid, 'SIGKILL'); } catch {}
    }, hardTimeoutMs);

    // 4. Build BrowserContext
    const ctxOpts: BrowserContextOptions = {
      userAgent: opts.userAgent ?? DEFAULT_USER_AGENT,
      ...(opts.contextOptions ?? {}),
    };
    if (opts.storageStatePath && !ctxOpts.storageState) {
      (ctxOpts as { storageState?: string }).storageState = opts.storageStatePath;
    }
    context = await browser.newContext(ctxOpts);

    // 5. Run the caller's automation
    const result = await fn({ browser, context });
    succeeded = true;

    // 6. Record success
    if (!skipCircuitBreaker) {
      await recordPlaywrightSuccess(agentId).catch(() => {});
    }

    return result;
  } catch (err) {
    // 6. Record failure (skip if it's our own circuit-open short-circuit; that
    // wasn't an automation failure, it was a refusal-to-run).
    if (!skipCircuitBreaker && !(err instanceof PlaywrightCircuitOpenError)) {
      const msg = (err as Error)?.message ?? String(err);
      await recordPlaywrightFailure(agentId, msg).catch(() => {});
    }
    throw err;
  } finally {
    // 7. Cleanup, every path
    if (killTimer) clearTimeout(killTimer);
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});

    // Belt-and-suspenders: only force-kill if chromium PID is still alive
    // after browser.close(). A short poll avoids signalling a freed/reused
    // PID.
    try {
      if (pid) {
        await new Promise((r) => setTimeout(r, POST_CLOSE_KILL_DELAY_MS));
        process.kill(pid, 0); // throws if already exited
        process.kill(pid, 'SIGKILL');
      }
    } catch {}
    if (taskId) unregisterPlaywrightProcess(taskId, pid);

    // Tag for any future async logging hook
    void succeeded;
  }
}
