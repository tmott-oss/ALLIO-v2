import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../db';
import { agentEventLog } from '@shared/schema';
import { eq } from 'drizzle-orm';
import { emitEvent, deriveContentHash } from '../agent-event-emitter';

const SOURCE_REF = `vitest-${Date.now()}`;

describe('agent-event-emitter', () => {
  beforeEach(async () => {
    await db.delete(agentEventLog).where(eq(agentEventLog.sourceRef, SOURCE_REF));
  });

  it('inserts a new event row and returns isNew=true', async () => {
    const r = await emitEvent({
      type: 'agent.run.started',
      sourceAgent: 'TEST',
      payload: { foo: 1 },
      idempotency: { sourceType: 'vitest', sourceRef: SOURCE_REF, contentHash: deriveContentHash({ type: 'agent.run.started', sourceAgent: 'TEST', payload: { foo: 1 } }) },
    });
    expect(r.isNew).toBe(true);
    expect(r.inserted).not.toBeNull();
    expect(r.inserted!.type).toBe('agent.run.started');
  });

  it('treats duplicate idempotency triple as a SQL no-op (isNew=false)', async () => {
    const idem = { sourceType: 'vitest', sourceRef: SOURCE_REF, contentHash: deriveContentHash({ type: 'agent.run.started', sourceAgent: 'TEST', payload: { foo: 1 } }) };
    const first = await emitEvent({ type: 'agent.run.started', sourceAgent: 'TEST', payload: { foo: 1 }, idempotency: idem });
    const second = await emitEvent({ type: 'agent.run.started', sourceAgent: 'TEST', payload: { foo: 1 }, idempotency: idem });
    expect(first.isNew).toBe(true);
    expect(second.isNew).toBe(false);
    expect(second.inserted).toBeNull();
  });

  it('rejects off-contract event types', async () => {
    await expect(
      emitEvent({
        type: 'totally.fake.event' as any,
        sourceAgent: 'TEST',
        payload: {},
        idempotency: { sourceType: 'vitest', sourceRef: SOURCE_REF, contentHash: 'a'.repeat(64) },
      }),
    ).rejects.toThrow();
  });

  it('emits monotonically-increasing cursors', async () => {
    const a = await emitEvent({
      type: 'agent.run.started', sourceAgent: 'TEST', payload: { i: 1 },
      idempotency: { sourceType: 'vitest', sourceRef: SOURCE_REF + ':a', contentHash: deriveContentHash({ type: 'agent.run.started', sourceAgent: 'TEST', payload: { i: 1 } }) },
    });
    const b = await emitEvent({
      type: 'agent.run.completed', sourceAgent: 'TEST', payload: { i: 2 },
      idempotency: { sourceType: 'vitest', sourceRef: SOURCE_REF + ':b', contentHash: deriveContentHash({ type: 'agent.run.completed', sourceAgent: 'TEST', payload: { i: 2 } }) },
    });
    expect(b.inserted!.cursor).toBeGreaterThan(a.inserted!.cursor);

    await db.delete(agentEventLog).where(eq(agentEventLog.sourceRef, SOURCE_REF + ':a'));
    await db.delete(agentEventLog).where(eq(agentEventLog.sourceRef, SOURCE_REF + ':b'));
  });
});
