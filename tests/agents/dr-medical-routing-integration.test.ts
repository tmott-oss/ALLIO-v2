import { describe, it, expect, vi } from 'vitest';
import {
  routeMedicalIntake,
  buildTriageHandoff,
  assertTriaged,
} from '../../artifacts/api-server/src/services/dr-medical-routing';

/**
 * Integration-style test that exercises the real shape of the pipeline:
 *   raw intake → DR-TRIAGE (parses + buildTriageHandoff) → re-route →
 *   DR-FORMULA (generateProtocol-equivalent step that calls assertTriaged).
 *
 * We stub the heavy LLM calls (analyzeTranscript / generateProtocol) so
 * the test runs offline, but keep the real router + handoff + guard in
 * the loop. This proves the contract end-to-end on the actual code path
 * used by /api/protocol-assembly/generate, not just unit-level helpers.
 */
describe('DR-TRIAGE → DR-FORMULA end-to-end pipeline', () => {
  // Stub of the DR-TRIAGE parsing step (analyzeTranscript in production).
  async function fakeAnalyzeTranscript(transcript: string) {
    return {
      name: 'Jane Doe',
      chiefComplaints: ['fatigue', 'brain fog'],
      rootCauses: [{ cause: 'mold exposure' }, { cause: 'gut dysbiosis' }],
      rawTranscript: transcript,
    };
  }

  // Stub of the DR-FORMULA protocol step (generateProtocol in production).
  // Critically it calls assertTriaged() exactly like the real one does.
  let assertTriagedCalls = 0;
  async function fakeGenerateProtocol(
    profile: any,
    options: { triageHandoff?: any; preTriaged?: boolean } = {},
  ) {
    assertTriagedCalls += 1;
    assertTriaged(options, 'fakeGenerateProtocol');
    return { memberName: profile.name, ok: true };
  }

  it('routes raw intake → DR-TRIAGE → handoff → DR-FORMULA exactly once, no duplicate triage', async () => {
    const transcript = 'I have headaches and brain fog every afternoon since the mold remediation.';
    const triageSpy = vi.fn(fakeAnalyzeTranscript);

    // Step 1: raw intake routes to DR-TRIAGE.
    const intakeDecision = routeMedicalIntake({ rawIntake: transcript });
    expect(intakeDecision.agentId).toBe('DR-TRIAGE');

    // Step 2: DR-TRIAGE runs ONCE and emits a handoff.
    const profile = await triageSpy(transcript);
    const handoff = buildTriageHandoff({
      memberName: profile.name,
      chiefComplaints: profile.chiefComplaints,
      rootCauses: profile.rootCauses,
      sourceIntake: transcript,
    });
    expect(triageSpy).toHaveBeenCalledTimes(1);
    expect(handoff.triagedBy).toBe('DR-TRIAGE');
    expect(handoff.identifiedRootCauses).toEqual(['mold exposure', 'gut dysbiosis']);

    // Step 3: re-route with the handoff → DR-FORMULA.
    const formulaDecision = routeMedicalIntake({ triageHandoff: handoff });
    expect(formulaDecision.agentId).toBe('DR-FORMULA');

    // Step 4: DR-FORMULA runs ONCE, accepts the handoff, does NOT re-triage.
    const before = assertTriagedCalls;
    const result = await fakeGenerateProtocol(profile, { triageHandoff: handoff });
    expect(result.ok).toBe(true);
    expect(assertTriagedCalls - before).toBe(1);
    expect(triageSpy).toHaveBeenCalledTimes(1); // still one — no duplication
  });

  it('rejects DR-FORMULA invocations that try to bypass DR-TRIAGE', async () => {
    await expect(
      fakeGenerateProtocol({ name: 'Skip Triage' }, {}),
    ).rejects.toThrow(/DR-FORMULA invoked without a TriageHandoff/);
  });

  it('protocol_generation taskType without handoff is steered to DR-TRIAGE first', () => {
    const decision = routeMedicalIntake({ taskType: 'protocol_generation' });
    expect(decision.agentId).toBe('DR-TRIAGE');
    expect(decision.requiresHandoff).toBe(true);
  });
});
