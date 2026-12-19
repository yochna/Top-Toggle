/** Pure review helpers (no framework imports) so they can be unit tested. */

export const REVIEW_TAGS_POSITIVE = ["On time", "Polite", "Clean work", "Fair price", "Fixed it right"] as const;
export const REVIEW_TAGS_NEGATIVE = ["Late", "Rude", "Messy", "Overpriced", "Not fixed properly"] as const;
export const ALL_REVIEW_TAGS: readonly string[] = [...REVIEW_TAGS_POSITIVE, ...REVIEW_TAGS_NEGATIVE];

/** Prior used so a brand-new technician is not ranked by one single review. */
export const SCORE_PRIOR_VALUE = 5.0;
export const SCORE_PRIOR_WEIGHT = 3;

/**
 * Dispatch score: a weighted average of the ratings received and a prior of
 * SCORE_PRIOR_VALUE worth SCORE_PRIOR_WEIGHT reviews. With no reviews the
 * score stays at 5.0; one 1-star review gives 4.0, not 1.0.
 */
export function computeHealthScore(ratings: number[]): number {
  const valid = ratings.filter((r) => Number.isFinite(r) && r >= 1 && r <= 5);
  const sum = valid.reduce((a, b) => a + b, 0);
  const score = (SCORE_PRIOR_VALUE * SCORE_PRIOR_WEIGHT + sum) / (SCORE_PRIOR_WEIGHT + valid.length);
  return Math.round(score * 100) / 100;
}

export function averageRating(ratings: number[]): number | null {
  const valid = ratings.filter((r) => Number.isFinite(r) && r >= 1 && r <= 5);
  if (valid.length === 0) return null;
  return Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 100) / 100;
}

export function cleanReviewTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const t of input) {
    if (typeof t === "string" && ALL_REVIEW_TAGS.includes(t)) seen.add(t);
    if (seen.size >= 5) break;
  }
  return Array.from(seen);
}

export function cleanReviewComment(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const text = input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, 500);
  return text.length ? text : null;
}
