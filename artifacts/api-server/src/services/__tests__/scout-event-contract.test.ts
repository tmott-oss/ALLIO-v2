import { describe, it, expect } from 'vitest';
import {
  EventTypeSchema,
  IntelIndustrySignalPayloadSchema,
  IntelIndustryDigestPayloadSchema,
} from '@shared/openclaw-contract';

describe('intel.industry contract types', () => {
  it('accepts the new SCOUT event types', () => {
    expect(() => EventTypeSchema.parse('intel.industry.signal')).not.toThrow();
    expect(() => EventTypeSchema.parse('intel.industry.digest')).not.toThrow();
  });

  it('still rejects off-contract event types', () => {
    expect(() => EventTypeSchema.parse('intel.industry.bogus')).toThrow();
  });

  it('validates a well-formed signal payload', () => {
    const payload = {
      headline: 'New agent framework released',
      summary: 'An agentic orchestration runtime with MCP support.',
      sourceUrl: 'https://example.com/post',
      source: 'tavily',
      tags: ['agent-frameworks', 'mcp'],
      impactScore: 73,
      suggestedDivision: 'engineering',
    };
    expect(() => IntelIndustrySignalPayloadSchema.parse(payload)).not.toThrow();
  });

  it('rejects a signal payload with a bad URL, score, or empty tags', () => {
    const base = {
      headline: 'x',
      summary: 'y',
      source: 'arxiv',
      tags: ['mcp'],
      impactScore: 50,
      suggestedDivision: 'engineering',
    };
    expect(() => IntelIndustrySignalPayloadSchema.parse({ ...base, sourceUrl: 'not-a-url' })).toThrow();
    expect(() =>
      IntelIndustrySignalPayloadSchema.parse({ ...base, sourceUrl: 'https://x.com', impactScore: 101 }),
    ).toThrow();
    expect(() =>
      IntelIndustrySignalPayloadSchema.parse({ ...base, sourceUrl: 'https://x.com', tags: [] }),
    ).toThrow();
    expect(() =>
      IntelIndustrySignalPayloadSchema.parse({ ...base, sourceUrl: 'https://x.com', suggestedDivision: 'nope' }),
    ).toThrow();
  });

  it('validates a well-formed digest payload', () => {
    const payload = {
      date: '2026-05-28',
      itemCount: 1,
      scannedCount: 42,
      topTags: ['agent-frameworks'],
      items: [
        {
          headline: 'New agent framework released',
          sourceUrl: 'https://example.com/post',
          impactScore: 73,
          suggestedDivision: 'engineering',
          tags: ['agent-frameworks'],
        },
      ],
    };
    expect(() => IntelIndustryDigestPayloadSchema.parse(payload)).not.toThrow();
  });
});
