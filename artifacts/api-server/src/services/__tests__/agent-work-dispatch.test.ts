import { describe, it, expect } from 'vitest';
import { __dispatchInternal } from '../agent-work-dispatch';

const { priorityToInt, resolveDivision } = __dispatchInternal;

describe('agent-work-dispatch priorityToInt', () => {
  it('maps the work-queue string priority onto the numeric task priority', () => {
    expect(priorityToInt('urgent')).toBe(1);
    expect(priorityToInt('high')).toBe(2);
    expect(priorityToInt('normal')).toBe(3);
    expect(priorityToInt('low')).toBe(4);
  });

  it('falls back to normal for unknown / missing priorities', () => {
    expect(priorityToInt('whatever' as any)).toBe(3);
    expect(priorityToInt(null)).toBe(3);
    expect(priorityToInt(undefined)).toBe(3);
  });
});

describe('agent-work-dispatch resolveDivision', () => {
  it('resolves a roster agent to its division without a DB round-trip', async () => {
    await expect(resolveDivision('MUSE')).resolves.toBe('marketing');
    await expect(resolveDivision('SENTINEL')).resolves.toBe('executive');
  });

  it('is case-insensitive on the agentId', async () => {
    await expect(resolveDivision('muse')).resolves.toBe('marketing');
  });
});
