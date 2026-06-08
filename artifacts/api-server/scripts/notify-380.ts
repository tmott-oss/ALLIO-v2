import { notifyTrusteeAction } from '../src/services/trustee-alerts';

const r = await notifyTrusteeAction({
  alertType: 'agent_lifecycle',
  title: 'Task #380: premium-tier rebalance complete (45/45 agents live)',
  message: [
    'Every active agent is now on its division-appropriate premium model.',
    '',
    'Distribution (45/45 live, 0 offline):',
    '  - claude/claude-sonnet-4-5-20250929 : 25 agents (leads, code, legal, protocols, strategy)',
    '  - gemini/gemini-3.5-flash           : 13 agents (member-facing chat & domain reasoning)',
    '  - openai/gpt-4o                     :  2 agents (HERMES, SCRIBE - workspace/signing tool-use)',
    '  - gemini/nano-banana-pro-preview    :  2 agents (PEXEL, PIXEL - image gen)',
    '  - research APIs                     :  3 agents (HIPPOCRATES, ORACLE, PARACELSUS)',
    '',
    '29 chat-reasoning agents promoted (rollback rows recorded under proposal_ids',
    'task-380:<agent>:<provider>-<model> for one-tap revert via the Task #367 UI).',
    '',
    'Net cost direction: up on the 16 agents promoted to Sonnet/GPT-4o, neutral on the',
    '13 chat agents kept on gemini-3.5-flash (premium reasoning, thinking-mode capable,',
    'efficient on cost). Trustee-approved tradeoff: premium tier where it matters,',
    'efficient tier where the workload is high-volume and routine.',
    '',
    'Note: 13 chat agents were briefly probed on gemini-2.5-pro and flipped model_down',
    'inside 30s (same boot-probe empty-text issue documented for that model in #339).',
    'Reverted to gemini-3.5-flash and reactivated; all probes now pass.',
  ].join('\n'),
  severity: 'medium',
  fromAgent: 'SENTINEL',
  entity: 'task-380',
  fingerprintInput: 'task-380:premium-tier-rebalance-complete',
  metadata: { task: 380, activeAgentCount: 45, promotions: 29 },
});
console.log(JSON.stringify(r, null, 2));
setTimeout(() => process.exit(0), 500);
