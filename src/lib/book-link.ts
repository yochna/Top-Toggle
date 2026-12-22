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
