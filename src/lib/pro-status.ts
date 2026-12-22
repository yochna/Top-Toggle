/** Account status names and badge tones, shared by the console and the Pro app. */
export const PRO_STATUS = {
  draft: ["Not submitted", "neutral"],
  pending: ["Pending", "amber"],
  approved: ["Verified", "green"],
  rejected: ["Rejected", "red"],
  suspended: ["Suspended", "red"],
  deactivated: ["Deactivated", "neutral"],
} as const;

export const DOCUMENT_KINDS = ["id_proof", "address_proof", "certificate", "other"] as const;
export const DOCUMENT_KIND_LABEL: Record<string, string> = { id_proof: "Photo ID", address_proof: "Address proof", certificate: "Trade certificate", other: "Other" };
export const DOCUMENT_STATE = { pending: ["Waiting for review", "amber"], verified: ["Verified", "green"], rejected: ["Rejected", "red"] } as const;
export const DOCUMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
