/**
 * Deep links into the booking form, e.g. from the public rate card.
 * Pure, so the link builder and the reader can be tested together.
 */
type Sub = { id: string };
type Cat = { id: string; slug: string; subs: Sub[] };

export function bookHref(service: string, issue?: string): string {
  const q = new URLSearchParams({ service });
  if (issue) q.set("issue", issue);
  return `/app/book?${q}`;
}

/** Matches link parameters against the live catalogue. Unknown or mismatched values are ignored. */
export function resolveBookLink<C extends Cat>(categories: C[], service?: string | null, issue?: string | null): { categoryId: string | null; issueId: string | null } {
  const cat = service ? categories.find((c) => c.id === service || c.slug === service) : categories.find((c) => issue && c.subs.some((s) => s.id === issue));
  if (!cat) return { categoryId: null, issueId: null };
  return { categoryId: cat.id, issueId: cat.subs.find((s) => s.id === issue)?.id ?? null };
}

export const bookAgainHref = (jobId: string) => `/app/book?again=${encodeURIComponent(jobId)}`;

export type RepeatBooking = { categoryId: string; issueId: string | null; addressId: string | null; customIssue: string; step: "issue" | "where" | "when" };

/**
 * Turns an earlier job into a new booking, starting at the first thing that still
 * needs an answer. Services, problems and addresses may have gone since then.
 */
export function resolveRepeat(
  categories: { id: string; slug: string; subs: { id: string; isOther: boolean }[] }[],
  addresses: { id: string; served: boolean }[],
  job: { categoryId: string; issueId: string | null; addressId: string | null; description: string },
): RepeatBooking | null {
  const cat = categories.find((c) => c.id === job.categoryId);
  if (!cat) return null;
  const sub = cat.subs.find((s) => s.id === job.issueId);
  const address = addresses.find((a) => a.id === job.addressId && a.served);
  return {
    categoryId: cat.id,
    issueId: sub?.id ?? null,
    addressId: address?.id ?? null,
    // Only a custom request is described in the customer's words; a listed problem starts clean.
    customIssue: sub?.isOther ? job.description : "",
    step: !sub ? "issue" : !address ? "where" : "when",
  };
}
