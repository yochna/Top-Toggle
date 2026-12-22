import { test } from "node:test";
import assert from "node:assert/strict";
import { bookHref, resolveBookLink, resolveRepeat } from "../../src/lib/book-link.ts";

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

const full = [{ id: "c1", slug: "plumber", subs: [{ id: "s1", isOther: false }, { id: "s9", isOther: true }] }];
const homes = [{ id: "a1", served: true }, { id: "a2", served: false }];
const old = { categoryId: "c1", issueId: "s1", addressId: "a1", description: "Tap drips at night" };

test("booking again only asks for a time", () => {
  assert.deepEqual(resolveRepeat(full, homes, old), { categoryId: "c1", issueId: "s1", addressId: "a1", customIssue: "", step: "when" });
});
test("booking a custom job again keeps its description", () => {
  assert.equal(resolveRepeat(full, homes, { ...old, issueId: "s9" })?.customIssue, "Tap drips at night");
});
test("booking again asks for whatever is no longer available", () => {
  assert.deepEqual([resolveRepeat(full, homes, { ...old, addressId: "a2" })?.step, resolveRepeat(full, homes, { ...old, addressId: "gone" })?.addressId], ["where", null]);
  assert.equal(resolveRepeat(full, homes, { ...old, issueId: "gone" })?.step, "issue");
  assert.equal(resolveRepeat(full, homes, { ...old, categoryId: "gone" }), null);
});
