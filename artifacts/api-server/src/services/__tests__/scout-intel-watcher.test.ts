import { describe, it, expect } from 'vitest';
import {
  scoreItem,
  RELEVANCE_TAXONOMY,
  TAG_DIVISION_ROUTING,
  DEFAULT_IMPACT_THRESHOLD,
  getImpactThreshold,
  __scoutInternal,
} from '../scout-intel-watcher';

describe('scout relevance scorer (golden set)', () => {
  it('returns zero/empty for an off-topic item', () => {
    const r = scoreItem({ title: 'Local bakery wins regional pie contest', summary: 'A cozy story.' });
    expect(r.tags).toEqual([]);
    expect(r.impactScore).toBe(0);
    expect(r.suggestedDivision).toBeNull();
  });

  it('tags a video-model item and routes it to marketing', () => {
    const r = scoreItem({
      title: 'Google releases Veo 3 text-to-video generation model',
      summary: 'New video generation model with image-to-video support.',
    });
    expect(r.tags).toContain('video-models');
    expect(r.suggestedDivision).toBe('marketing');
    expect(r.impactScore).toBeGreaterThan(0);
  });

  it('tags an agent-framework item and routes it to engineering', () => {
    const r = scoreItem({
      title: 'New multi-agent framework adds agent orchestration and tool use',
      summary: 'An agentic runtime with function calling.',
    });
    expect(r.tags[0]).toBe('agent-frameworks');
    expect(r.suggestedDivision).toBe('engineering');
  });

  it('tags an MCP item and routes it to engineering', () => {
    const r = scoreItem({
      title: 'Anthropic ships Model Context Protocol mcp server spec update',
      summary: 'The context protocol now supports more transports.',
    });
    expect(r.tags).toContain('mcp');
    expect(r.suggestedDivision).toBe('engineering');
  });

  it('tags an LLM pricing item and routes it to financial', () => {
    const r = scoreItem({
      title: 'OpenAI announces major price cut: lower cost per token',
      summary: 'Inference cost drops, cheaper per million tokens.',
    });
    expect(r.tags).toContain('llm-cost');
    expect(r.suggestedDivision).toBe('financial');
  });

  it('tags a compliance item and routes it to legal', () => {
    const r = scoreItem({
      title: 'EU AI Act enforcement begins; new regulation for model providers',
      summary: 'Regulatory compliance obligations expand.',
    });
    expect(r.tags).toContain('compliance');
    expect(r.suggestedDivision).toBe('legal');
  });

  it('gives peptides-regulatory the highest single-tag weight (mission-critical)', () => {
    const peptide = scoreItem({
      title: 'FDA updates compounding rules for BPC-157 and GLP-1 peptides',
      summary: 'New guidance on semaglutide and research chemical status.',
    });
    expect(peptide.tags).toContain('peptides-regulatory');
    expect(peptide.suggestedDivision).toBe('legal');
    expect(peptide.impactScore).toBeGreaterThanOrEqual(DEFAULT_IMPACT_THRESHOLD);
  });

  it('awards a breadth bonus when multiple tags match', () => {
    const single = scoreItem({ title: 'A new embeddings model for vector search' });
    const multi = scoreItem({
      title: 'A new embeddings model with agent framework tool use and MCP server support',
      summary: 'Also includes a price cut on cost per token.',
    });
    expect(multi.tags.length).toBeGreaterThan(single.tags.length);
    expect(multi.impactScore).toBeGreaterThan(single.impactScore);
  });

  it('applies a recency boost for very recent items', () => {
    const base = { title: 'New agent framework released', summary: 'agentic orchestration' };
    const fresh = scoreItem({ ...base, publishedAt: new Date().toISOString() });
    const stale = scoreItem({ ...base, publishedAt: '2020-01-01T00:00:00.000Z' });
    expect(fresh.impactScore).toBeGreaterThanOrEqual(stale.impactScore);
  });

  it('clamps impactScore to 0..100', () => {
    const r = scoreItem({
      title: 'peptide BPC-157 GLP-1 FDA compounding agent framework mcp embeddings price cut video generation regulation',
      summary: 'peptide GLP-1 semaglutide tirzepatide agentic mcp server embeddings vector search price cut text-to-video EU AI Act',
    });
    expect(r.impactScore).toBeLessThanOrEqual(100);
    expect(r.impactScore).toBeGreaterThan(0);
  });
});

describe('scout taxonomy + routing invariants', () => {
  it('every taxonomy tag has a division route', () => {
    for (const entry of RELEVANCE_TAXONOMY) {
      expect(TAG_DIVISION_ROUTING[entry.tag]).toBeDefined();
    }
  });

  it('every taxonomy tag is a valid contract IntelTag', () => {
    for (const entry of RELEVANCE_TAXONOMY) {
      expect(() => __scoutInternal.IntelTagSchema.parse(entry.tag)).not.toThrow();
    }
  });

  it('weights are within 0..1 and keywords non-empty', () => {
    for (const entry of RELEVANCE_TAXONOMY) {
      expect(entry.weight).toBeGreaterThan(0);
      expect(entry.weight).toBeLessThanOrEqual(1);
      expect(entry.keywords.length).toBeGreaterThan(0);
    }
  });

  it('threshold defaults sanely and honors a valid env override', () => {
    delete process.env.SCOUT_IMPACT_THRESHOLD;
    expect(getImpactThreshold()).toBe(DEFAULT_IMPACT_THRESHOLD);
    process.env.SCOUT_IMPACT_THRESHOLD = '70';
    expect(getImpactThreshold()).toBe(70);
    process.env.SCOUT_IMPACT_THRESHOLD = 'garbage';
    expect(getImpactThreshold()).toBe(DEFAULT_IMPACT_THRESHOLD);
    delete process.env.SCOUT_IMPACT_THRESHOLD;
  });
});

describe('scout url normalization', () => {
  it('strips fragments and preserves identity', () => {
    expect(__scoutInternal.normalizeUrl('https://x.com/a?b=1#frag')).toBe('https://x.com/a?b=1');
    expect(__scoutInternal.normalizeUrl('not a url')).toBe('not a url');
  });
});
