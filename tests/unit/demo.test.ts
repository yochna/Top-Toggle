import test from "node:test";
import assert from "node:assert/strict";
import { demoAllowed, demoCodeOk, demoCookie, demoOpen } from "../../src/lib/demo.ts";
import { authHref, forInvite, keepsNext } from "../../src/lib/auth/society-entry.ts";

const ok = { DEMO_LOGIN: "on", VERCEL_ENV: "preview", NEXT_PUBLIC_SUPABASE_URL: "https://demoproject.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "x" };
test("demo sign-in needs every lock open", () => {
  assert.equal(demoOpen(ok), true);
  assert.equal(demoOpen({ ...ok, DEMO_LOGIN: undefined }), false);
  assert.equal(demoOpen({ ...ok, VERCEL_ENV: "production" }), false, "never on the live website");
  assert.equal(demoOpen({ ...ok, NEXT_PUBLIC_SUPABASE_URL: "https://aqomiutmxlqeemmjtrns.supabase.co" }), false, "never on the live database");
  assert.equal(demoOpen({ ...ok, NEXT_PUBLIC_SUPABASE_URL: undefined }), false);
});
test("only a real invitation link survives sign-up", () => {
  const link = "/pro/join?invite=0b6b2f0e-1111-4222-8333-444455556666";
  assert.equal(forInvite(link), true);
  assert.equal(authHref("/signup", link), `/signup?next=${encodeURIComponent(link)}`);
  for (const bad of ["/pro/join", "/pro/join?invite=x", link + "&next=//evil.example", "//evil.example" + link, "https://evil.example" + link, undefined]) assert.equal(keepsNext(bad), false);
});
test("on the live site only the private link opens the demo", () => {
  const live = { VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: "https://aqomiutmxlqeemmjtrns.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "x", DEMO_CODE: "abcdefgh12345678" };
  assert.equal(demoAllowed(undefined, live), false, "a stranger sees nothing");
  assert.equal(demoCodeOk("wrong", live), false);
  assert.equal(demoCodeOk(live.DEMO_CODE, live), true);
  assert.equal(demoAllowed(demoCookie(live), live), true);
  assert.equal(demoAllowed(demoCookie(live), { ...live, DEMO_CODE: "another-code-123456" }), false, "changing the code ends old browsers");
  for (const code of [undefined, "", "short"]) {
    const off = { ...live, DEMO_CODE: code };
    assert.equal(demoCodeOk(code, off), false);
    assert.equal(demoAllowed(demoCookie(off), off), false, "off without a long code");
  }
});
