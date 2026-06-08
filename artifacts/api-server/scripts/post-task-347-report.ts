/**
 * One-shot Trustee completion report for Task #347
 * (Weekly upgrade pass: blood / skin / X-ray tools).
 *
 * Checked-in deliverable so the upgrade-pass summary is reproducible
 * and visible in the diff. Re-runnable via:
 *   pnpm --filter @workspace/api-server exec tsx scripts/post-task-347-report.ts
 */
import { sendToTrustee } from "../src/services/openclaw";

const REPORT = `Task #347 Weekly Upgrade Pass — Blood / Skin / X-Ray Tools — COMPLETE

WHAT CHANGED
1. scheduleWeeklyMedicalEnhancement now uses ISO year-week as the SOLE idempotency key (via acquireIdempotencySlot + weeklyBucket). Removed the rolling 7-day "recent task" prefilter that could suppress a new week's task after a restart or drift.
2. HIPPOCRATES weekly X-ray review RE-ENABLED — /api/xray/upload-analyze is live with jiviai/Jivi-RadX-v1 and Drive archival. UI badge now reads "Live · jiviai/Jivi-RadX-v1" to make the go/no-go status unambiguous.
3. Blood Microscopy (GPT-4o) prompt refreshed for the new live-blood scope hardware: explicit live + dry-layer marker taxonomy (rouleaux, echinocytes, fibrin spicules, L-forms, PPPs, free-radical zones), image-quality gating, calibrated confidence tiers. JSON contract widened with imageQuality.
4. Skin Cancer (VRJBro/skin-cancer-detection): widened SUSPICIOUS_TOKENS (BCC/SCC/akiec/actinic/dysplastic/atypical/mel_*); confidence-aware tier ('elevated' | 'low' | 'indeterminate'); top-level "assessment", ABCDE copy AND findings "Assessment" row are now ALL derived from the same tier, so a low-confidence label no longer falsely reports "Appears benign".

WHAT TO TEST (microscope flow first, per hardware arrival)
- Doctor Portal → Blood Analysis: upload a poor smear → response should include imageQuality:"poor"|"marginal" and confidence:"low". Upload a clean smear → imageQuality:"adequate" with moderate/high confidence.
- Doctor Portal → Skin Analysis: non-dermoscopic photo → top-level assessment reads "Indeterminate — …" (NOT "Appears benign").
- Doctor Portal → X-Ray: upload a dental panoramic → analysis fields populate AND a file is archived to the configured Drive X-ray folder.
- Restart api-server twice in the same ISO week → exactly ONE weekly-audit task per agent (DR-FORMULA / HIPPOCRATES / PARACELSUS / DR-TRIAGE) for the current YYYY-Www bucket.

WHAT IS STILL OFF (out of scope for #347)
- OpenClaw → Telegram webhook circuit breaker keeps tripping (3-fail pause). Reports are queued but delivery is intermittent.
- Auto-Implementer health check reports ~21 issues across 26 agent output folders — needs a triage pass.

CADENCE: uniform 7-day ISO-week across blood / x-ray / ecs / skin.
WRITE-BACK SAFETY: unchanged — IMPLEMENT_* outputs remain Trustee-gated, only AUTO-IMPLEMENTER writes to repo.`;

(async () => {
  try {
    await sendToTrustee("SENTINEL", REPORT, "normal");
    console.log("Trustee report for Task #347 posted.");
  } catch (e: any) {
    console.error("Send failed (likely Telegram circuit-breaker open):", e?.message);
    process.exitCode = 1;
  }
})();
