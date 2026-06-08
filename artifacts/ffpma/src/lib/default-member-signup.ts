import {
  canonicalDefaultMemberSignupUrl,
  DEFAULT_HOUSE_CLINIC_ID,
} from "@shared/canonical-urls";

/**
 * Resolved house clinic id used by every public "Become a Member" CTA on
 * pages that don't carry a doctor referral code.
 *
 * Override at build time with `VITE_DEFAULT_HOUSE_CLINIC_ID`:
 *   - any clinic id (e.g. "4") => attributes signups to that clinic
 *   - "none" or "" => signup link emitted with no clinic_id
 */
const rawOverride = import.meta.env.VITE_DEFAULT_HOUSE_CLINIC_ID as
  | string
  | undefined;

const houseClinicId: string | null =
  rawOverride === undefined
    ? DEFAULT_HOUSE_CLINIC_ID
    : rawOverride === "" || rawOverride.toLowerCase() === "none"
      ? null
      : rawOverride;

export const defaultMemberSignupUrl = canonicalDefaultMemberSignupUrl(houseClinicId);
