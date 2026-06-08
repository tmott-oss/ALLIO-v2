/**
 * DR-TRIAGE vs DR-FORMULA — single-source-of-truth routing contract.
 *
 * Both agents touch the medical intake / protocol pipeline, so historically
 * requests bounced between them and protocols were occasionally generated
 * by the wrong path. This module is the one place that decides which agent
 * owns a given request and defines the handoff payload between them.
 *
 * Contract (mirror of docs/operational/DR-FORMULA-AGENT-DESIGN.md §
 * "DR-TRIAGE vs DR-FORMULA Ownership Contract"):
 *
 *   DR-TRIAGE owns:
 *     - First contact with a member's symptoms / intake form / call transcript.
 *     - Symptom assessment, complexity classification (L1–L4), red-flag
 *       detection, lab-order suggestions, 5R-phase identification.
 *     - Producing a structured TriageHandoff payload.
 *
 *   DR-FORMULA owns:
 *     - Building the full personalized 90-day healing protocol from a
 *       TriageHandoff payload (or an equivalent already-triaged source
 *       such as the curated Kathryn Smith timeline file).
 *     - Catalog matching, peptide / IV / dietary stacks, PDF + slides
 *       deliverables, QA validation.
 *
 *   DR-FORMULA never re-runs triage. If a request lacks triage data it is
 *   routed to DR-TRIAGE first; the resulting handoff then unblocks
 *   DR-FORMULA.
 */

export const DR_TRIAGE_OWNERSHIP = {
  agentId: 'DR-TRIAGE' as const,
  label: 'Diagnostic Triage & Intake',
  scope: [
    'Initial symptom assessment',
    'Intake-form / call-transcript review',
    'Complexity classification (L1–L4)',
    'Red-flag detection and emergency referral',
    'Lab-order recommendations',
    '5R phase identification (which phase the member starts in)',
    'Produces TriageHandoff for DR-FORMULA',
  ],
};

export const DR_FORMULA_OWNERSHIP = {
  agentId: 'DR-FORMULA' as const,
  label: 'Personalized Protocol Generation',
  scope: [
    'Consumes a TriageHandoff payload',
    'Generates the full 90-day 5R protocol document',
    'Catalog matching (peptides, IVs, supplements, ECS, dietary)',
    'Citations, PDF + Google Slides deliverables',
    'Protocol QA validation (methodology / catalog / template)',
  ],
};

export const MEDICAL_AGENT_OWNERSHIP = [
  DR_TRIAGE_OWNERSHIP,
  DR_FORMULA_OWNERSHIP,
] as const;

export type MedicalAgentId = 'DR-TRIAGE' | 'DR-FORMULA';

/**
 * The shape of a request entering the medical pipeline. Callers populate
 * whichever fields they have; the router uses presence of `triageHandoff`
 * (or `preTriaged: true`) to decide which agent owns it.
 */
export interface MedicalIntakeRequest {
  /** Free-text symptom description, intake form, or call transcript. */
  rawIntake?: string;
  /** Set when an upstream system (e.g. doctor portal) has already triaged. */
  preTriaged?: boolean;
  /** Completed handoff payload produced by DR-TRIAGE. */
  triageHandoff?: TriageHandoff;
  /** Optional explicit task type for unambiguous routing. */
  taskType?:
    | 'symptom_assessment'
    | 'lab_order'
    | 'protocol_generation'
    | 'protocol_qa';
}

/**
 * The single, canonical payload DR-TRIAGE hands off to DR-FORMULA.
 * Shape is intentionally flat & explicit so DR-FORMULA does not need to
 * re-parse or re-triage anything.
 */
export interface TriageHandoff {
  memberId?: string;
  memberName: string;
  triagedAt: string; // ISO timestamp
  triagedBy: 'DR-TRIAGE';
  /** Level 1 (straightforward) → Level 4 (critical / refer out). */
  complexityLevel: 1 | 2 | 3 | 4;
  /** Which 5R phase the member should start in. */
  recommendedStartPhase: 'REMOVE' | 'RESTORE' | 'REPLENISH' | 'REGENERATE' | 'REBALANCE';
  chiefComplaints: string[];
  identifiedRootCauses: string[];
  recommendedLabs: string[];
  redFlags: string[];
  /** Free-text clinical summary for DR-FORMULA's context window. */
  clinicalSummary: string;
  /** Original intake text, preserved for audit. */
  sourceIntake: string;
}

export interface RoutingDecision {
  agentId: MedicalAgentId;
  reason: string;
  /** True if this request needs DR-TRIAGE first before DR-FORMULA can run. */
  requiresHandoff: boolean;
}

/**
 * Deterministically route a medical intake request to exactly one agent.
 *
 * Rules (evaluated top-down):
 *   1. If a TriageHandoff is attached, or the caller asserts `preTriaged`,
 *      or the explicit task type is protocol_generation / protocol_qa
 *      → DR-FORMULA.
 *   2. Otherwise (raw intake, symptom assessment, lab order, anything
 *      requiring clinical assessment) → DR-TRIAGE.
 */
export function routeMedicalIntake(req: MedicalIntakeRequest): RoutingDecision {
  if (req.triageHandoff) {
    return {
      agentId: 'DR-FORMULA',
      reason: 'TriageHandoff payload present — DR-FORMULA generates protocol.',
      requiresHandoff: false,
    };
  }

  if (req.preTriaged) {
    return {
      agentId: 'DR-FORMULA',
      reason: 'Caller asserted request is already triaged — DR-FORMULA generates protocol.',
      requiresHandoff: false,
    };
  }

  if (req.taskType === 'protocol_generation' || req.taskType === 'protocol_qa') {
    // Owned by DR-FORMULA, but it cannot run without a triage handoff. Route
    // BACK to DR-TRIAGE first so the contract cannot be bypassed by callers
    // that ignore `requiresHandoff`. After DR-TRIAGE produces a handoff,
    // a re-route lands the request on DR-FORMULA via rule #1.
    return {
      agentId: 'DR-TRIAGE',
      reason: `Task type "${req.taskType}" requires a TriageHandoff — DR-TRIAGE must triage first before DR-FORMULA can take over.`,
      requiresHandoff: true,
    };
  }

  if (req.taskType === 'symptom_assessment' || req.taskType === 'lab_order') {
    return {
      agentId: 'DR-TRIAGE',
      reason: `Task type "${req.taskType}" is owned by DR-TRIAGE.`,
      requiresHandoff: false,
    };
  }

  return {
    agentId: 'DR-TRIAGE',
    reason: 'Raw intake / unclassified medical request — DR-TRIAGE assesses first.',
    requiresHandoff: false,
  };
}

/**
 * Guard for DR-FORMULA entry points. Throws if the caller tries to invoke
 * protocol generation without a triage handoff and without an explicit
 * `preTriaged` assertion. Prevents DR-FORMULA from silently re-running
 * triage on raw intake text.
 */
export function assertTriaged(req: MedicalIntakeRequest, context: string): void {
  if (req.triageHandoff || req.preTriaged) return;
  throw new Error(
    `[dr-medical-routing] ${context}: DR-FORMULA invoked without a TriageHandoff. ` +
    `Route the request through DR-TRIAGE first, or set preTriaged: true if the ` +
    `source data (e.g. curated timeline file) was triaged out-of-band.`
  );
}

/**
 * DR-TRIAGE handoff builder. Given a structured profile already produced by
 * the upstream triage step (analyzeTranscript / profileFromIntakeForm /
 * curated timeline), produces the canonical TriageHandoff payload that
 * DR-FORMULA consumes. This is the integration glue that turns the
 * implicit "the route just parsed the intake" step into an explicit
 * DR-TRIAGE → DR-FORMULA handoff.
 *
 * Callers pass any profile-shaped object; only fields needed for the
 * handoff are read, so this avoids a hard dependency on PatientProfile.
 */
export function buildTriageHandoff(input: {
  memberName: string;
  memberId?: string;
  chiefComplaints?: string[];
  rootCauses?: Array<{ cause: string }>;
  recommendedLabs?: string[];
  redFlags?: string[];
  clinicalSummary?: string;
  sourceIntake: string;
  complexityLevel?: 1 | 2 | 3 | 4;
  recommendedStartPhase?: TriageHandoff['recommendedStartPhase'];
}): TriageHandoff {
  return {
    memberId: input.memberId,
    memberName: input.memberName || 'Unknown Member',
    triagedAt: new Date().toISOString(),
    triagedBy: 'DR-TRIAGE',
    complexityLevel: input.complexityLevel ?? 2,
    recommendedStartPhase: input.recommendedStartPhase ?? 'REMOVE',
    chiefComplaints: input.chiefComplaints ?? [],
    identifiedRootCauses: (input.rootCauses ?? []).map((r) => r.cause).filter(Boolean),
    recommendedLabs: input.recommendedLabs ?? [],
    redFlags: input.redFlags ?? [],
    clinicalSummary:
      input.clinicalSummary ??
      `Triaged from intake. ${input.chiefComplaints?.length ?? 0} chief complaints, ${input.rootCauses?.length ?? 0} root causes identified.`,
    sourceIntake: input.sourceIntake,
  };
}
