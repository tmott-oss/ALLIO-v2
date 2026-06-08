import { describe, it, expect } from 'vitest';
import { detectBreaches } from '../agent-promise-tracker';

describe('detectBreaches (pure)', () => {
  const now = new Date('2026-05-28T12:00:00Z');

  it('marks an open promise as breached once dueAt has passed', () => {
    const d = detectBreaches(
      [{ id: 'p1', status: 'open', dueAt: new Date('2026-05-28T11:00:00Z'), warningWindowSec: 3600 }],
      now,
    );
    expect(d).toEqual([{ promiseId: 'p1', action: 'mark_breached' }]);
  });

  it('marks an at_risk promise as breached once dueAt has passed', () => {
    const d = detectBreaches(
      [{ id: 'p1', status: 'at_risk', dueAt: new Date('2026-05-28T11:00:00Z'), warningWindowSec: 3600 }],
      now,
    );
    expect(d).toEqual([{ promiseId: 'p1', action: 'mark_breached' }]);
  });

  it('flags an open promise as at_risk inside the warning window', () => {
    const d = detectBreaches(
      [{ id: 'p1', status: 'open', dueAt: new Date('2026-05-28T13:00:00Z'), warningWindowSec: 4 * 3600 }],
      now,
    );
    expect(d).toEqual([{ promiseId: 'p1', action: 'mark_at_risk' }]);
  });

  it('leaves an open promise outside warning window untouched', () => {
    const d = detectBreaches(
      [{ id: 'p1', status: 'open', dueAt: new Date('2026-05-29T00:00:00Z'), warningWindowSec: 3600 }],
      now,
    );
    expect(d).toEqual([]);
  });

  it('does not re-flag an at_risk promise still inside the window', () => {
    const d = detectBreaches(
      [{ id: 'p1', status: 'at_risk', dueAt: new Date('2026-05-28T13:00:00Z'), warningWindowSec: 4 * 3600 }],
      now,
    );
    expect(d).toEqual([]);
  });

  it('ignores delivered/cancelled promises', () => {
    const d = detectBreaches(
      [
        { id: 'p1', status: 'delivered', dueAt: new Date('2026-05-28T11:00:00Z'), warningWindowSec: 3600 },
        { id: 'p2', status: 'cancelled', dueAt: new Date('2026-05-28T11:00:00Z'), warningWindowSec: 3600 },
      ],
      now,
    );
    expect(d).toEqual([]);
  });
});
