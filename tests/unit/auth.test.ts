import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNext, uuidSchema } from "../../src/lib/validation/common.ts";
import { PASSWORD_CHANGE_WINDOW, secondsSinceSignIn } from "../../src/lib/auth/recent.ts";

test("redirects stay on this site", () => {
  for (const ok of ["/go", "/app/jobs/1?x=a b#top", "/login?next=/pro", "/app/book?note=https://x.test"]) assert.ok(safeNext(ok).startsWith("/") && safeNext(ok) !== "/go" || ok === "/go", ok);
  for (const bad of [null, "", "https://evil.test", "//evil.test", "/\\evil.test", "/\t/evil.test", "/\n/evil.test", "/\r//evil.test", "\t//evil.test", "/..//evil.test", "/.//evil.test", "javascript:alert(1)", "evil.test", "/" + "a".repeat(3000)]) {
    assert.equal(safeNext(bad), "/go", JSON.stringify(bad));
  }
  for (const n of ["/a", "/..//evil.test", "/%2f%2fevil.test", "/%09/evil.test"]) assert.equal(new URL(safeNext(n), "https://site.test").origin, "https://site.test");
});

const token = (payload: unknown) => `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.s`;
test("a password change needs a recent sign-in", () => {
  const now = Date.UTC(2026, 11, 22);
  assert.equal(secondsSinceSignIn(token({ amr: [{ method: "password", timestamp: now / 1000 - 60 }] }), now), 60);
  assert.ok(secondsSinceSignIn(token({ amr: [{ method: "otp", timestamp: now / 1000 - 86400 }] }), now) > PASSWORD_CHANGE_WINDOW);
  for (const bad of ["", "x", "a.b.c", token({}), token({ amr: [] }), token({ amr: [{ method: "password" }] })]) assert.equal(secondsSinceSignIn(bad, now), Infinity, bad);
});

test("ids: any UUID version, nothing else", () => {
  assert.ok(uuidSchema.safeParse("10000000-0000-0000-0000-000000000001").success);
  assert.ok(!uuidSchema.safeParse("1 or 1=1").success);
});
