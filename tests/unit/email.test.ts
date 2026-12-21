import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, renderNotificationEmail } from "../../src/lib/email/template.ts";
import { sendWithResend } from "../../src/lib/email/resend.ts";

test("escapes HTML in user-supplied text", () => {
  assert.equal(escapeHtml(`<b>"x" & 'y'</b>`), "&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;");
  const m = renderNotificationEmail({ title: "<script>", body: "a & b", link: null, businessName: "Palm <Court>", toName: null }, "https://app.example");
  assert.ok(!m.html.includes("<script>"));
  assert.ok(m.html.includes("Palm &lt;Court&gt;"));
});

test("links only to app paths, made absolute", () => {
  const ok = renderNotificationEmail({ title: "t", body: "b", link: "/app/requests/1", businessName: null, toName: "Rita Resident" }, "https://app.example/");
  assert.ok(ok.html.includes('href="https://app.example/app/requests/1"'));
  assert.ok(ok.text.includes("Hello Rita,"));
  for (const bad of ["https://evil.example", "//evil.example", "javascript:alert(1)"]) {
    const m = renderNotificationEmail({ title: "t", body: "b", link: bad, businessName: null, toName: null }, "https://app.example");
    assert.ok(!m.html.includes("evil") && !m.html.includes("javascript"), bad);
  }
});

test("sends to Resend with auth and idempotency key", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const fake = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return new Response(JSON.stringify({ id: "msg_123" }), { status: 200 });
  }) as unknown as typeof fetch;
  const r = await sendWithResend({ apiKey: "re_test", from: "T <a@b.in>", to: "x@y.in", subject: "s", html: "<p>h</p>", text: "h", idempotencyKey: "k1" }, fake);
  assert.deepEqual(r, { ok: true, id: "msg_123" });
  assert.equal(seen!.url, "https://api.resend.com/emails");
  const h = seen!.init.headers as Record<string, string>;
  assert.equal(h.Authorization, "Bearer re_test");
  assert.equal(h["Idempotency-Key"], "k1");
  assert.deepEqual(JSON.parse(seen!.init.body as string).to, ["x@y.in"]);
});

test("classifies failures", async () => {
  const mk = (status: number) => (async () => new Response(JSON.stringify({ name: "e", message: "m" }), { status })) as unknown as typeof fetch;
  const base = { apiKey: "k", from: "f", to: "t", subject: "s", html: "h", text: "t" };
  assert.equal((await sendWithResend(base, mk(422))).ok, false);
  assert.deepEqual(await sendWithResend(base, mk(422)), { ok: false, error: "422 e m", retryable: false });
  assert.equal(((await sendWithResend(base, mk(503))) as { retryable: boolean }).retryable, true);
  const boom = (async () => { throw new Error("network down"); }) as unknown as typeof fetch;
  assert.deepEqual(await sendWithResend(base, boom), { ok: false, error: "network down", retryable: true });
});
