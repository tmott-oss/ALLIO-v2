import { describe, it, expect, vi } from 'vitest';
import {
  extractCommitment,
  parseExtraction,
  createPromiseFromCommitment,
  chatCommitmentHash,
  DEFAULT_COMMITMENT_DEADLINE_SEC,
  type CommitmentExtraction,
} from '../commitment-extractor';

const baseInput = {
  trusteeMessage: 'Can you get me the Q3 compliance report?',
  agentReply: '',
  agentName: 'ATLAS',
  now: new Date('2026-05-29T12:00:00Z'),
};

const alwaysAvailable = () => true;

describe('parseExtraction', () => {
  it('parses an explicit timeline into a normalized ISO dueAt', () => {
    const out = parseExtraction(
      JSON.stringify({ committed: true, summary: 'Deliver Q3 report', dueAt: '2026-05-31T17:00:00Z' }),
    );
    expect(out.committed).toBe(true);
    expect(out.summary).toBe('Deliver Q3 report');
    expect(out.dueAt).toBe('2026-05-31T17:00:00.000Z');
  });

  it('keeps committed true but dueAt null when no timeline is parseable', () => {
    const out = parseExtraction(
      JSON.stringify({ committed: true, summary: 'Deliver the report', dueAt: null }),
    );
    expect(out).toEqual({ committed: true, summary: 'Deliver the report', dueAt: null });
  });

  it('treats an unparseable dueAt string as null', () => {
    const out = parseExtraction(
      JSON.stringify({ committed: true, summary: 'soon', dueAt: 'whenever I get to it' }),
    );
    expect(out.committed).toBe(true);
    expect(out.dueAt).toBeNull();
  });

  it('returns a safe non-commitment for committed:false', () => {
    const out = parseExtraction(JSON.stringify({ committed: false, summary: '', dueAt: null }));
    expect(out).toEqual({ committed: false, summary: '', dueAt: null });
  });

  it('tolerates markdown code fences around the JSON', () => {
    const out = parseExtraction(
      '```json\n{ "committed": true, "summary": "ship it", "dueAt": "2026-06-01T00:00:00Z" }\n```',
    );
    expect(out.committed).toBe(true);
    expect(out.dueAt).toBe('2026-06-01T00:00:00.000Z');
  });

  it('returns a safe no-op for malformed output', () => {
    expect(parseExtraction('not json at all')).toEqual({ committed: false, summary: '', dueAt: null });
    expect(parseExtraction('')).toEqual({ committed: false, summary: '', dueAt: null });
    expect(parseExtraction('{ broken json')).toEqual({ committed: false, summary: '', dueAt: null });
  });
});

describe('extractCommitment', () => {
  it('returns the parsed commitment for an explicit timeline', async () => {
    const caller = vi.fn(async () =>
      JSON.stringify({ committed: true, summary: 'Deliver Q3 report', dueAt: '2026-05-31T17:00:00Z' }),
    );
    const out = await extractCommitment(baseInput, { caller, available: alwaysAvailable });
    expect(out).toEqual({ committed: true, summary: 'Deliver Q3 report', dueAt: '2026-05-31T17:00:00.000Z' });
    expect(caller).toHaveBeenCalledOnce();
  });

  it('returns committed with null dueAt when no timeline given', async () => {
    const caller = vi.fn(async () => JSON.stringify({ committed: true, summary: 'Deliver report', dueAt: null }));
    const out = await extractCommitment(baseInput, { caller, available: alwaysAvailable });
    expect(out).toEqual({ committed: true, summary: 'Deliver report', dueAt: null });
  });

  it('returns non-commitment when the agent did not commit', async () => {
    const caller = vi.fn(async () => JSON.stringify({ committed: false, summary: '', dueAt: null }));
    const out = await extractCommitment(baseInput, { caller, available: alwaysAvailable });
    expect(out.committed).toBe(false);
  });

  it('degrades to no-op on malformed LLM output', async () => {
    const caller = vi.fn(async () => 'I think maybe sometime soon??');
    const out = await extractCommitment(baseInput, { caller, available: alwaysAvailable });
    expect(out).toEqual({ committed: false, summary: '', dueAt: null });
  });

  it('degrades to no-op when the LLM call throws', async () => {
    const caller = vi.fn(async () => {
      throw new Error('gemini 503');
    });
    const out = await extractCommitment(baseInput, { caller, available: alwaysAvailable });
    expect(out).toEqual({ committed: false, summary: '', dueAt: null });
  });

  it('skips extraction entirely when the provider is unavailable', async () => {
    const caller = vi.fn(async () => JSON.stringify({ committed: true, summary: 'x', dueAt: null }));
    const out = await extractCommitment(baseInput, { caller, available: () => false });
    expect(caller).not.toHaveBeenCalled();
    expect(out.committed).toBe(false);
  });
});

describe('chatCommitmentHash', () => {
  it('is stable across whitespace/case variations of the same summary', () => {
    const a = chatCommitmentHash('ATLAS', 'Deliver Q3 report');
    const b = chatCommitmentHash('atlas', '  deliver   q3 REPORT ');
    expect(a).toBe(b);
  });

  it('differs for different agents', () => {
    expect(chatCommitmentHash('ATLAS', 'x')).not.toBe(chatCommitmentHash('TERRA', 'x'));
  });
});

describe('createPromiseFromCommitment', () => {
  const now = new Date('2026-05-29T12:00:00Z');

  function makeEmitStub() {
    const seen = new Set<string>();
    const calls: any[] = [];
    const emit = vi.fn(async (input: any) => {
      calls.push(input);
      const isNew = !seen.has(input.contentHash);
      seen.add(input.contentHash);
      return {
        promise: {
          id: `promise-${input.contentHash.slice(0, 8)}`,
          dueAt: input.dueAt,
        } as any,
        isNew,
      };
    });
    return { emit, calls };
  }

  it('does nothing for a non-commitment', async () => {
    const { emit } = makeEmitStub();
    const res = await createPromiseFromCommitment(
      {
        agentId: 'ATLAS',
        extraction: { committed: false, summary: '', dueAt: null },
        trusteeMessage: 'hi',
        agentReply: 'hello',
        source: 'test',
        now,
      },
      emit,
    );
    expect(res.created).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it('emits a promise with the extracted dueAt', async () => {
    const { emit, calls } = makeEmitStub();
    const extraction: CommitmentExtraction = {
      committed: true,
      summary: 'Deliver Q3 report',
      dueAt: '2026-05-31T17:00:00.000Z',
    };
    const res = await createPromiseFromCommitment(
      { agentId: 'ATLAS', extraction, trusteeMessage: 'report?', agentReply: 'I will by Saturday', source: 'test', now },
      emit,
    );
    expect(res.created).toBe(true);
    expect(res.assumedDeadline).toBe(false);
    expect(res.dueAt?.toISOString()).toBe('2026-05-31T17:00:00.000Z');
    expect(calls[0].dueAt.toISOString()).toBe('2026-05-31T17:00:00.000Z');
    expect(calls[0].agentId).toBe('ATLAS');
  });

  it('applies a default assumed deadline when no timeline is parseable', async () => {
    const { emit, calls } = makeEmitStub();
    const extraction: CommitmentExtraction = { committed: true, summary: 'Deliver report', dueAt: null };
    const res = await createPromiseFromCommitment(
      { agentId: 'ATLAS', extraction, trusteeMessage: 'report?', agentReply: 'I will deliver it', source: 'test', now },
      emit,
    );
    expect(res.created).toBe(true);
    expect(res.assumedDeadline).toBe(true);
    const expected = new Date(now.getTime() + DEFAULT_COMMITMENT_DEADLINE_SEC * 1000);
    expect(calls[0].dueAt.toISOString()).toBe(expected.toISOString());
    expect(calls[0].detail).toContain('DEADLINE ASSUMED');
  });

  it('is idempotent: the same commitment from the same agent reuses one promise', async () => {
    const { emit, calls } = makeEmitStub();
    const extraction: CommitmentExtraction = {
      committed: true,
      summary: 'Deliver Q3 report',
      dueAt: '2026-05-31T17:00:00.000Z',
    };
    const args = {
      agentId: 'ATLAS',
      extraction,
      trusteeMessage: 'report?',
      agentReply: 'I will',
      source: 'test',
      now,
    };
    const first = await createPromiseFromCommitment(args, emit);
    const second = await createPromiseFromCommitment(args, emit);

    expect(first.isNew).toBe(true);
    expect(second.isNew).toBe(false);
    expect(first.promiseId).toBe(second.promiseId);
    expect(calls[0].contentHash).toBe(calls[1].contentHash);
  });

  it('reports an error when emitPromise throws rather than crashing', async () => {
    const emit = vi.fn(async () => {
      throw new Error('db down');
    });
    const res = await createPromiseFromCommitment(
      {
        agentId: 'ATLAS',
        extraction: { committed: true, summary: 'x', dueAt: null },
        trusteeMessage: 'm',
        agentReply: 'r',
        source: 'test',
        now,
      },
      emit,
    );
    expect(res.created).toBe(false);
    expect(res.error).toContain('db down');
  });
});
