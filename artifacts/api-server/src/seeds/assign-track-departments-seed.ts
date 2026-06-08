import { db } from "../db";
import { trainingTracks } from "@shared/schema";
import { eq } from "drizzle-orm";

/**
 * Assigns a `department` to every EXISTING training track so the College
 * catalog can group them. The three new college tracks (Nutrition & Minerals,
 * Microbiome & Terrain, Holistic Foundations) set their own department in
 * their respective seed files. Idempotent: re-running simply re-applies the
 * same mapping. Matches by track id first, falling back to slug, so it works
 * regardless of whether ids are uuids or stable slugs.
 */
const DEPARTMENT_BY_TRACK: Record<string, string> = {
  // Frequency Medicine
  "track-frequency-medicine-basics": "Frequency Medicine",
  "frequency-medicine-basics": "Frequency Medicine",

  // Peptide Therapeutics
  "track-peptide-protocols-101": "Peptide Therapeutics",
  "peptide-protocols-101": "Peptide Therapeutics",
  "track-peptide-science": "Peptide Therapeutics",
  "peptide-science-certification": "Peptide Therapeutics",

  // Endocannabinoid System
  "ecs-foundations": "Endocannabinoid System",
  "ecs-practitioner": "Endocannabinoid System",
  "ecs-advanced-specialist": "Endocannabinoid System",

  // Live Blood Analysis
  "357a1206-4b92-43e7-92bb-78c820c7fcea": "Live Blood Analysis",
  "nulife-live-blood-certification": "Live Blood Analysis",
  "eff2404b-b0ac-4425-a4c7-d96f1408214d": "Live Blood Analysis",
  "nulife-dry-blood-ost-certification": "Live Blood Analysis",
  "track-lba-practitioner": "Live Blood Analysis",

  // PMA & Legal
  "pma-law-principles": "PMA & Legal Education",

  // Professional Onboarding
  "site-training-doctors": "Professional Onboarding",
  "site-training-new-staff": "Professional Onboarding",

  // Advanced Therapeutics
  "004d8ed8-e9cf-4868-9f71-307c6e921794": "Advanced Therapeutics",
  "advanced-treatment-modalities": "Advanced Therapeutics",
};

export async function seedTrackDepartments() {
  console.log("[Dept Seed] Assigning departments to existing training tracks...");
  const tracks = await db.select().from(trainingTracks);
  let updated = 0;

  for (const track of tracks) {
    if (track.department) continue; // already assigned (e.g. the new college tracks)
    const dept =
      DEPARTMENT_BY_TRACK[track.id] ||
      (track.slug ? DEPARTMENT_BY_TRACK[track.slug] : undefined);
    if (!dept) {
      console.log(`[Dept Seed] No department mapping for track ${track.id} (${track.slug}) — leaving unassigned.`);
      continue;
    }
    await db.update(trainingTracks).set({ department: dept }).where(eq(trainingTracks.id, track.id));
    updated++;
  }

  console.log(`[Dept Seed] Department assignment complete: ${updated} track(s) updated.`);
  return { updated };
}
