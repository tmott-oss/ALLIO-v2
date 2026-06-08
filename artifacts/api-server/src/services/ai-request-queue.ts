interface QueuedRequest {
  id: string;
  callType: string;
  position: number;
  addedAt: number;
  resolve: (value: void) => void;
  reject: (reason: Error) => void;
}

interface QueueConfig {
  maxConcurrent: number;
  maxQueueSize: number;
  timeoutMs: number;
}

const QUEUE_CONFIGS: Record<string, QueueConfig> = {
  'protocol-generation': { maxConcurrent: 4, maxQueueSize: 50, timeoutMs: 120_000 },
  'protocol-builder': { maxConcurrent: 4, maxQueueSize: 50, timeoutMs: 120_000 },
  'document-generation': { maxConcurrent: 6, maxQueueSize: 100, timeoutMs: 90_000 },
  'analysis': { maxConcurrent: 8, maxQueueSize: 200, timeoutMs: 60_000 },
  'agent-chat': { maxConcurrent: 10, maxQueueSize: 500, timeoutMs: 60_000 },
  'general': { maxConcurrent: 12, maxQueueSize: 500, timeoutMs: 60_000 },
};

const DEFAULT_CONFIG: QueueConfig = { maxConcurrent: 10, maxQueueSize: 200, timeoutMs: 60_000 };

class ConcurrencyQueue {
  private active = 0;
  private queue: QueuedRequest[] = [];
  private config: QueueConfig;
  private totalProcessed = 0;
  private totalRejected = 0;
  private totalTimedOut = 0;
  readonly name: string;

  constructor(name: string, config: QueueConfig) {
    this.name = name;
    this.config = config;
  }

  async acquire(requestId: string): Promise<void> {
    if (this.active < this.config.maxConcurrent) {
      this.active++;
      return;
    }

    if (this.queue.length >= this.config.maxQueueSize) {
      this.totalRejected++;
      throw new Error(`Queue [${this.name}] is full (${this.config.maxQueueSize} pending). Try again later.`);
    }

    return new Promise<void>((resolve, reject) => {
      const entry: QueuedRequest = {
        id: requestId,
        callType: this.name,
        position: this.queue.length + 1,
        addedAt: Date.now(),
        resolve,
        reject,
      };

      const timeout = setTimeout(() => {
        const idx = this.queue.indexOf(entry);
        if (idx >= 0) {
          this.queue.splice(idx, 1);
          this.totalTimedOut++;
          reject(new Error(`Queue [${this.name}] timeout after ${this.config.timeoutMs}ms`));
        }
      }, this.config.timeoutMs);

      const origResolve = entry.resolve;
      entry.resolve = (val) => {
        clearTimeout(timeout);
        origResolve(val);
      };

      this.queue.push(entry);
    });
  }

  release(): void {
    this.active = Math.max(0, this.active - 1);
    this.totalProcessed++;

    if (this.queue.length > 0) {
      const next = this.queue.shift()!;
      this.active++;
      next.resolve();
    }
  }

  getStats() {
    return {
      name: this.name,
      active: this.active,
      maxConcurrent: this.config.maxConcurrent,
      queued: this.queue.length,
      maxQueueSize: this.config.maxQueueSize,
      totalProcessed: this.totalProcessed,
      totalRejected: this.totalRejected,
      totalTimedOut: this.totalTimedOut,
      queuePositions: this.queue.map(q => ({
        id: q.id,
        position: this.queue.indexOf(q) + 1,
        waitingMs: Date.now() - q.addedAt,
      })),
    };
  }
}

const queues = new Map<string, ConcurrencyQueue>();

function getQueue(callType: string): ConcurrencyQueue {
  if (!queues.has(callType)) {
    const config = QUEUE_CONFIGS[callType] || DEFAULT_CONFIG;
    queues.set(callType, new ConcurrencyQueue(callType, config));
  }
  return queues.get(callType)!;
}

export async function acquireSlot(callType: string, requestId?: string): Promise<() => void> {
  const queue = getQueue(callType);
  const id = requestId || `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  await queue.acquire(id);
  return () => queue.release();
}

export function getQueueStats() {
  const allStats: Record<string, ReturnType<ConcurrencyQueue['getStats']>> = {};
  for (const [name, queue] of queues) {
    allStats[name] = queue.getStats();
  }

  for (const [name, config] of Object.entries(QUEUE_CONFIGS)) {
    if (!allStats[name]) {
      allStats[name] = {
        name,
        active: 0,
        maxConcurrent: config.maxConcurrent,
        queued: 0,
        maxQueueSize: config.maxQueueSize,
        totalProcessed: 0,
        totalRejected: 0,
        totalTimedOut: 0,
        queuePositions: [],
      };
    }
  }

  return allStats;
}

export function getQueuePosition(callType: string): { active: number; queued: number; maxConcurrent: number } {
  const queue = getQueue(callType);
  const stats = queue.getStats();
  return { active: stats.active, queued: stats.queued, maxConcurrent: stats.maxConcurrent };
}
