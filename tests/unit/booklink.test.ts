import { test } from "node:test";
import assert from "node:assert/strict";
import { bookHref, resolveBookLink } from "../../src/lib/book-link.ts";

const cats = [{ id: "c1", slug: "plumber", subs: [{ id: "s1" }, { id: "s2" }] }, { id: "c2", slug: "electrician", subs: [{ id: "s3" }] }];

test("a rate-card link opens the form with that service and issue", () => {
  const q = new URL(bookHref("c1", "s2"), "https://x.test").searchParams;
  assert.deepEqual(resolveBookLink(cats, q.get("service"), q.get("issue")), { categoryId: "c1", issueId: "s2" });
});
test("slugs work, and an issue alone finds its service", () => {
  assert.deepEqual(resolveBookLink(cats, "electrician", null), { categoryId: "c2", issueId: null });
  assert.deepEqual(resolveBookLink(cats, null, "s3"), { categoryId: "c2", issueId: "s3" });
});
test("unknown or mismatched values are ignored", () => {
  assert.deepEqual(resolveBookLink(cats, "c1", "s3"), { categoryId: "c1", issueId: null });
  assert.deepEqual(resolveBookLink(cats, "nope", "s3"), { categoryId: null, issueId: null });
  assert.deepEqual(resolveBookLink(cats), { categoryId: null, issueId: null });
});
