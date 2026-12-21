/** Staff-facing labels and badge tones for a Pro's application status. */
export const PRO_STATUS = {
  draft: ["Not submitted", "neutral"],
  pending: ["To review", "amber"],
  approved: ["Approved", "green"],
  rejected: ["Rejected", "red"],
  suspended: ["Suspended", "red"],
} as const;
