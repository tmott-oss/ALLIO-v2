import { Router } from 'express';
import { getAIHealthReport } from '../services/ai-fallback';
import { getUsageSummary, getRecentLogs } from '../services/ai-cost-tracker';
import { getAICacheStats, clearAICache } from '../services/ai-response-cache';
import { getQueueStats } from '../services/ai-request-queue';
import { getAIProviderLimiterStats } from '../lib/rate-limiter';
import { getAllCircuitBreakerStats } from '../lib/circuit-breaker';
import { AGENT_MODEL_ASSIGNMENTS } from '../services/sentinel-orchestrator';

const router = Router();

router.get('/dashboard', async (_req, res) => {
  try {
    const [healthReport, usageSummary, cacheStats, queueStats, rateLimitStats, circuitBreakerStats] = await Promise.all([
      Promise.resolve(getAIHealthReport()),
      getUsageSummary('day'),
      Promise.resolve(getAICacheStats()),
      Promise.resolve(getQueueStats()),
      Promise.resolve(getAIProviderLimiterStats()),
      Promise.resolve(getAllCircuitBreakerStats()),
    ]);

    const providerChainOrder = ['gemini', 'abacus', 'openai', 'claude', 'openrouter', 'self-hosted'];

    const agentAssignments: Record<string, { provider: string; model: string; agents: string[] }> = {};
    for (const [agentId, config] of Object.entries(AGENT_MODEL_ASSIGNMENTS)) {
      const key = `${config.provider}/${config.model}`;
      if (!agentAssignments[key]) {
        agentAssignments[key] = { provider: config.provider, model: config.model, agents: [] };
      }
      agentAssignments[key].agents.push(agentId);
    }

    res.json({
      timestamp: new Date().toISOString(),
      providerChainOrder,
      health: healthReport,
      usage: usageSummary,
      cache: cacheStats,
      queues: queueStats,
      rateLimits: rateLimitStats,
      circuitBreakers: circuitBreakerStats,
      agentAssignments,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/usage', async (req, res) => {
  try {
    const period = (req.query.period as 'day' | 'week' | 'month') || 'day';
    const summary = await getUsageSummary(period);
    res.json(summary);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/usage/logs', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const logs = await getRecentLogs(Math.min(limit, 200));
    res.json({ logs, count: logs.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/cache', (_req, res) => {
  try {
    res.json(getAICacheStats());
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/cache/clear', (_req, res) => {
  try {
    const cleared = clearAICache();
    res.json({ cleared, message: `Cleared ${cleared} cached AI responses` });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/queues', (_req, res) => {
  try {
    res.json(getQueueStats());
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/rate-limits', (_req, res) => {
  try {
    res.json({
      aiProviders: getAIProviderLimiterStats(),
      circuitBreakers: getAllCircuitBreakerStats(),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/agents', (_req, res) => {
  try {
    const assignments: Record<string, any> = {};
    for (const [agentId, config] of Object.entries(AGENT_MODEL_ASSIGNMENTS)) {
      assignments[agentId] = {
        provider: config.provider,
        model: config.model,
        specialty: config.specialty,
      };
    }
    res.json({
      totalAgents: Object.keys(assignments).length,
      assignments,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
