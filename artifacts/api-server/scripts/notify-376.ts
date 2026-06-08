import { notifyTrusteeAction } from '../src/services/trustee-alerts';

const r = await notifyTrusteeAction({
  alertType: 'agent_lifecycle',
  title: 'Task #376: ANTIGRAVITY retired, DAEDALUS promoted to Sonnet 4.5',
  message: [
    'ANTIGRAVITY has been retired from the live agent registry (is_active=false).',
    'Its VPS/PM2 specialty no longer applies (Allio left VPS hosting).',
    '',
    'DAEDALUS has been promoted from openai/gpt-4o to claude/claude-sonnet-4-5-20250929 and now owns',
    'cross-division code & knowledge-base implementation. A premium-tier guardrail in',
    'agent-tier-guardrail.ts blocks any cross-division implementation routing to OpenRouter/economy',
    'models.',
    '',
    'Active agent count: 47 -> 46.',
    'Rollback: agent_upgrade_history rows recorded under proposal_ids "promote:daedalus:sonnet-4.5"',
    'and "retire:antigravity" - usable by the Task #367 rollback UI.',
  ].join('\n'),
  severity: 'high',
  fromAgent: 'SENTINEL',
  entity: 'task-376',
  fingerprintInput: 'task-376:retire-antigravity-promote-daedalus',
  metadata: { task: 376, activeAgentCount: 46 },
});
console.log(JSON.stringify(r, null, 2));
setTimeout(() => process.exit(0), 500);
