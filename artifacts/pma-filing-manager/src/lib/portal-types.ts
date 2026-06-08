export const US_STATES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut",
  "Delaware", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa",
  "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan",
  "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire",
  "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio",
  "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota",
  "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia",
  "Wisconsin", "Wyoming"
];

export interface AdditionalOfficer {
  name: string;
  title: string;
  phone: string;
  email: string;
}

export interface FilingFormData {
  clinicAddress: string;
  clinicCity: string;
  clinicState: string;
  clinicZip: string;
  principalOfficerName: string;
  principalOfficerTitle: string;
  principalOfficerSSN: string;
  principalOfficerPhone: string;
  principalOfficerEmail: string;
  additionalOfficers: AdditionalOfficer[];
  formationDate: string;
  purpose: string;
  clinicType: string;
  clinicServices: string;
  clinicModalities: string;
  parentSupport: string;
  membershipRequirements: string;
  governanceStructure: string;
  meetingFrequency: string;
  votingRights: string;
  dissolutionProcess: string;
  customPmaName: string;
  wantsDifferentPmaName: string;
}

export interface GeneratedDocs {
  articles?: string;
  bylaws?: string;
  memberContract?: string;
  networkAgreement?: string;
  stateAddendum?: string;
}

export const ADDENDUM_STATES = ["New York", "California"];

export function asString(val: unknown): string {
  if (typeof val === "string") return val;
  if (val && typeof val === "object" && "content" in val) return String((val as Record<string, unknown>).content);
  if (val && typeof val === "object") return JSON.stringify(val);
  return "";
}

export function isTruthy(val: unknown): boolean {
  return !!val;
}

export const DEFAULT_FORM_DATA: FilingFormData = {
  clinicAddress: "",
  clinicCity: "",
  clinicState: "Texas",
  clinicZip: "",
  principalOfficerName: "",
  principalOfficerTitle: "Trustee",
  principalOfficerSSN: "",
  principalOfficerPhone: "",
  principalOfficerEmail: "",
  additionalOfficers: [],
  formationDate: new Date().toISOString().split("T")[0],
  purpose: "To provide private health and wellness services to members under constitutional protections",
  clinicType: "",
  clinicServices: "",
  clinicModalities: "",
  parentSupport: "",
  membershipRequirements: "Must sign membership agreement and pay $10.00 unified membership fee (covers both clinic PMA and FFPMA network)",
  governanceStructure: "Board of Trustees with Trustee, 1st Trustee, 2nd Trustee, Secretary, and Treasurer",
  meetingFrequency: "Quarterly",
  votingRights: "One vote per member",
  dissolutionProcess: "Requires unanimous Trustee consent and 3/4 member ratification",
  customPmaName: "",
  wantsDifferentPmaName: "no",
};
