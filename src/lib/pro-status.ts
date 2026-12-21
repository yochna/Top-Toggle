/** Staff-facing labels and badge tones for a Pro's account status. */
export const PRO_STATUS = {
  draft: ["Not live", "neutral"],
  pending: ["Legacy pending", "amber"],
  approved: ["Live", "green"],
  rejected: ["Returned", "red"],
  suspended: ["Suspended", "red"],
} as const;
