/**
 * Tracks live Playwright browser PIDs per task so the scheduler can SIGKILL
 * them when a JS-level Promise.race timeout fires (Playwright's `browser.close()`
 * occasionally hangs on a frozen renderer; only OS-level signal kills are
 * guaranteed to free the scheduler slot).
 */
const taskToPids = new Map<string, Set<number>>();

export function registerPlaywrightProcess(taskId: string | undefined, pid: number | undefined) {
  if (!taskId || !pid) return;
  let set = taskToPids.get(taskId);
  if (!set) {
    set = new Set();
    taskToPids.set(taskId, set);
  }
  set.add(pid);
}

export function unregisterPlaywrightProcess(taskId: string | undefined, pid: number | undefined) {
  if (!taskId || !pid) return;
  const set = taskToPids.get(taskId);
  if (!set) return;
  set.delete(pid);
  if (set.size === 0) taskToPids.delete(taskId);
}

/**
 * Force-kills every browser PID registered to a task. Returns the number
 * of PIDs signalled. Safe to call repeatedly.
 */
export function killPlaywrightProcessesForTask(taskId: string | undefined): number {
  if (!taskId) return 0;
  const set = taskToPids.get(taskId);
  if (!set) return 0;
  let killed = 0;
  for (const pid of set) {
    try {
      process.kill(pid, 'SIGKILL');
      killed++;
    } catch {}
  }
  taskToPids.delete(taskId);
  return killed;
}

export function listRegisteredPlaywrightPids(): Array<{ taskId: string; pids: number[] }> {
  return Array.from(taskToPids.entries()).map(([taskId, pids]) => ({
    taskId,
    pids: Array.from(pids),
  }));
}
