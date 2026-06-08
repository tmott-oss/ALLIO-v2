import { TTLCache } from '../lib/cache';
import { createHash } from 'crypto';

interface CachedAIResponse {
  response: string;
  provider: string;
  model: string;
  qualityScore: number;
  cachedAt: string;
}

const AI_CACHE_TTLS: Record<string, number> = {
  'protocol-generation': 0,
  'protocol-builder': 0,
  'agent-chat': 0,
  'document-generation': 3600_000,
  'peptide-console': 1800_000,
  'analysis': 3600_000,
  'general': 7200_000,
  'training-content': 86400_000,
  'research': 3600_000,
  'support': 1800_000,
  'vision': 0,
};

const aiResponseCache = new TTLCache(1000);

let cacheHits = 0;
let cacheNearHits = 0;
let cacheMisses = 0;
let cacheSaves = 0;

function exactKey(prompt: string, model: string, callType: string, systemPrompt?: string): string {
  const input = systemPrompt ? `${callType}:${model}:${systemPrompt}:${prompt}` : `${callType}:${model}:${prompt}`;
  const hash = createHash('sha256').update(input).digest('hex').substring(0, 32);
  return `ai:${callType}:${model}:${hash}`;
}

function normalizePrompt(prompt: string): string {
  return prompt
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\w\s]/g, '')
    .trim();
}

function nearKey(prompt: string, model: string, callType: string, systemPrompt?: string): string {
  const normalized = normalizePrompt(prompt);
  const sysNorm = systemPrompt ? normalizePrompt(systemPrompt) : '';
  const input = sysNorm ? `${callType}:${model}:${sysNorm}:${normalized}` : `${callType}:${model}:${normalized}`;
  const hash = createHash('sha256').update(input).digest('hex').substring(0, 32);
  return `ai:near:${callType}:${model}:${hash}`;
}

export function isCacheable(callType: string): boolean {
  const ttl = AI_CACHE_TTLS[callType];
  return ttl !== undefined && ttl > 0;
}

export function getCachedResponse(prompt: string, model: string, callType: string, systemPrompt?: string): CachedAIResponse | undefined {
  if (!isCacheable(callType)) {
    cacheMisses++;
    return undefined;
  }

  const exact = aiResponseCache.get<CachedAIResponse>(exactKey(prompt, model, callType, systemPrompt));
  if (exact) {
    cacheHits++;
    return exact;
  }

  const near = aiResponseCache.get<CachedAIResponse>(nearKey(prompt, model, callType, systemPrompt));
  if (near) {
    cacheNearHits++;
    return near;
  }

  cacheMisses++;
  return undefined;
}

export function setCachedResponse(
  prompt: string,
  model: string,
  callType: string,
  response: string,
  provider: string,
  qualityScore: number,
  systemPrompt?: string
): void {
  if (!isCacheable(callType)) return;

  const ttl = AI_CACHE_TTLS[callType];
  const entry: CachedAIResponse = {
    response,
    provider,
    model,
    qualityScore,
    cachedAt: new Date().toISOString(),
  };
  aiResponseCache.set<CachedAIResponse>(exactKey(prompt, model, callType, systemPrompt), entry, ttl);
  aiResponseCache.set<CachedAIResponse>(nearKey(prompt, model, callType, systemPrompt), entry, ttl);
  cacheSaves++;
}

export function getAICacheStats() {
  return {
    ...aiResponseCache.stats(),
    hits: cacheHits,
    nearHits: cacheNearHits,
    misses: cacheMisses,
    saves: cacheSaves,
    hitRate: cacheHits + cacheNearHits + cacheMisses > 0
      ? Math.round(((cacheHits + cacheNearHits) / (cacheHits + cacheNearHits + cacheMisses)) * 100)
      : 0,
    ttlConfig: AI_CACHE_TTLS,
  };
}

export function clearAICache(): number {
  const size = aiResponseCache.size;
  aiResponseCache.clear();
  return size;
}
