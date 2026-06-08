import { describe, it, expect } from 'vitest';
import {
  routeMedicalIntake,
  assertTriaged,
  DR_TRIAGE_OWNERSHIP,
  DR_FORMULA_OWNERSHIP,
  type TriageHandoff,
} from '../../artifacts/api-server/src/services/dr-medical-routing';

const sampleHandoff: TriageHandoff = {
  memberName: 'Test Member',
  triagedAt: new Date().toISOString(),
  triagedBy: 'DR-TRIAGE',
  complexityLevel: 2,
  recommendedStartPhase: 'REMOVE',
  chiefComplaints: ['fatigue'],
  identifiedRootCauses: ['mold exposure'],
  recommendedLabs: ['mycotoxin panel'],
  redFlags: [],
  clinicalSummary: 'Mid-complexity mold case, ready for protocol build.',
  sourceIntake: 'Member reports chronic fatigue since water-damaged home...',
};

describe('DR-TRIAGE vs DR-FORMULA routing contract', () => {
  it('owns distinct, non-overlapping scopes', () => {
    expect(DR_TRIAGE_OWNERSHIP.agentId).toBe('DR-TRIAGE');
    expect(DR_FORMULA_OWNERSHIP.agentId).toBe('DR-FORMULA');
    expect(DR_TRIAGE_OWNERSHIP.agentId).not.toBe(DR_FORMULA_OWNERSHIP.agentId);
  });

  it('routes raw intake to DR-TRIAGE (never DR-FORMULA)', () => {
    const decision = routeMedicalIntake({
      rawIntake: 'I have headaches and brain fog every afternoon.',
    });
    expect(decision.agentId).toBe('DR-TRIAGE');
  });

  it('routes symptom_assessment task to DR-TRIAGE', () => {
    const decision = routeMedicalIntake({ taskType: 'symptom_assessment' });
    expect(decision.agentId).toBe('DR-TRIAGE');
  });

  it('routes lab_order task to DR-TRIAGE', () => {
    const decision = routeMedicalIntake({ taskType: 'lab_order' });
    expect(decision.agentId).toBe('DR-TRIAGE');
  });

  it('routes a request with a TriageHandoff to DR-FORMULA', () => {
    const decision = routeMedicalIntake({ triageHandoff: sampleHandoff });
    expect(decision.agentId).toBe('DR-FORMULA');
    expect(decision.requiresHandoff).toBe(false);
  });

  it('routes preTriaged requests to DR-FORMULA', () => {
    const decision = routeMedicalIntake({
      preTriaged: true,
      taskType: 'protocol_generation',
    });
    expect(decision.agentId).toBe('DR-FORMULA');
  });

  it('routes protocol_qa to DR-FORMULA when preTriaged', () => {
    const decision = routeMedicalIntake({
      preTriaged: true,
      taskType: 'protocol_qa',
    });
    expect(decision.agentId).toBe('DR-FORMULA');
  });

  it('routes protocol_generation WITHOUT a handoff back to DR-TRIAGE first', () => {
    const decision = routeMedicalIntake({ taskType: 'protocol_generation' });
    expect(decision.agentId).toBe('DR-TRIAGE');
    expect(decision.requiresHandoff).toBe(true);
  });

  it('representative end-to-end: intake → DR-TRIAGE → handoff → DR-FORMULA, no duplication', () => {
    // Step 1: raw intake lands on DR-TRIAGE.
    const first = routeMedicalIntake({
      rawIntake: 'Chronic fatigue, mold exposure, brain fog.',
    });
    expect(first.agentId).toBe('DR-TRIAGE');

    // Step 2: DR-TRIAGE produces a handoff. Re-routing the resulting
    // request must land on DR-FORMULA exactly once — never bounce back.
    const second = routeMedicalIntake({ triageHandoff: sampleHandoff });
    expect(second.agentId).toBe('DR-FORMULA');

    // Step 3: a third pass with the same handoff must remain on
    // DR-FORMULA (idempotent, no duplicate triage).
    const third = routeMedicalIntake({ triageHandoff: sampleHandoff });
    expect(third.agentId).toBe('DR-FORMULA');
    expect(third.agentId).toBe(second.agentId);
  });

  it('assertTriaged throws when DR-FORMULA is invoked on raw intake', () => {
    expect(() => assertTriaged({ rawIntake: 'help' }, 'unit-test')).toThrow(
      /DR-FORMULA invoked without a TriageHandoff/,
    );
  });

  it('assertTriaged passes when handoff or preTriaged is present', () => {
    expect(() =>
      assertTriaged({ triageHandoff: sampleHandoff }, 'unit-test'),
    ).not.toThrow();
    expect(() => assertTriaged({ preTriaged: true }, 'unit-test')).not.toThrow();
  });
});
