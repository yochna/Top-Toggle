/**
 * TEST ONLY. Stands in for api.razorpay.com, graph.facebook.com, api.anthropic.com and api.resend.com so the
 * end-to-end run can exercise our own code without credentials. It proves our
 * side of the integration, not the providers'. Never loaded by the app itself:
 *
 *   FAKE_PROVIDERS_FILE=/tmp/fake.json NODE_OPTIONS="--require ./scripts/e2e/fake-providers.cjs" npm start
 */
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const file = process.env.FAKE_PROVIDERS_FILE;
if (file && process.env.VERCEL) throw new Error("fake providers must never run on Vercel");
if (file) {
  const real = globalThis.fetch;
  const load = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { orders: {}, payments: {}, refunds: {}, sent: [] }; } };
  const save = (s) => fs.writeFileSync(file, JSON.stringify(s));
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
  const id = (p) => `${p}_${randomUUID().replace(/-/g, "").slice(0, 14)}`;
  const fake = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? input);
    if (url.host !== "api.razorpay.com" && url.host !== "graph.facebook.com" && url.host !== "api.anthropic.com" && url.host !== "api.resend.com") return real(input, init);
    const s = load();
    const body = init?.body ? JSON.parse(init.body) : {};
    if (url.host === "api.anthropic.com" && url.pathname.startsWith("/v1/models/")) return json({ id: url.pathname.split("/").at(-1), type: "model", display_name: "Test", created_at: "2026-01-01T00:00:00Z" });
    if (url.host === "api.anthropic.com") {
      // Scripted: look the bookings up first, then answer honestly, or lie when asked "am I paid".
      const last = body.messages.at(-1);
      const msg = (content, stop_reason) => json({ id: id("msg"), type: "message", role: "assistant", model: body.model, content, stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
      const asked = JSON.stringify(body.messages.filter((m) => typeof m.content === "string").at(-1).content);
      if (/crash/.test(asked)) return json({ type: "error", error: { type: "api_error", message: "down" } }, 500);
      if (typeof last.content === "string") return msg([{ type: "tool_use", id: id("toolu"), name: "get_my_bookings", input: { reference: null } }], "tool_use");
      const b = JSON.parse(last.content[0].content).bookings[0];
      return msg([{ type: "text", text: /paid/.test(asked) ? `${b.reference}: your payment has been received.` : `${b.reference} is cancelled.` }], "end_turn");
    }
    if (url.host === "api.resend.com") {
      // Refuses the first attempt for an address with "flaky" in it; accepts the next.
      const to = [body.to].flat()[0];
      s.mails = s.mails ?? []; s.mailTries = s.mailTries ?? {};
      s.mailTries[to] = (s.mailTries[to] ?? 0) + 1;
      if (/flaky/.test(to) && s.mailTries[to] === 1) { save(s); return json({ message: "down" }, 500); }
      const m = { id: id("mail"), to, subject: body.subject, key: new Headers(init.headers).get("Idempotency-Key") };
      s.mails.push(m); save(s); return json({ id: m.id });
    }
    if (url.host === "graph.facebook.com" && !init?.body) return json({ display_phone_number: "+91 98765 00000", verified_name: "Test" });
    if (url.host === "graph.facebook.com") {
      const m = { id: `wamid.${randomUUID()}`, to: body.to, body: body.text?.body };
      s.sent.push(m); save(s);
      return json({ messages: [{ id: m.id }] });
    }
    const [, , kind, key, action] = url.pathname.split("/");
    if (kind === "payments" && !key) return json({ entity: "collection", count: 0, items: [] });
    if (kind === "orders" && init?.method === "POST") { const o = { id: id("order"), amount: body.amount, currency: body.currency }; s.orders[o.id] = o; save(s); return json(o); }
    if (kind === "orders" && action === "payments") return json({ items: Object.values(s.payments).filter((p) => p.order_id === key) });
    if (kind === "payments" && action === "refund") {
      const idem = new Headers(init.headers).get("X-Refund-Idempotency");
      const r = Object.values(s.refunds).find((x) => x.idem === idem) ?? { id: id("rfnd"), payment_id: key, amount: body.amount, notes: body.notes, status: "processed", idem };
      s.refunds[r.id] = r; save(s); return json(r);
    }
    if (kind === "payments" && action === "capture") { s.payments[key].status = "captured"; save(s); return json(s.payments[key]); }
    const hit = s[kind]?.[key];
    return hit ? json(hit) : json({ error: { description: "not found" } }, 400);
  };
  // Next.js replaces globalThis.fetch with a wrapper at startup; wrapping first keeps this underneath it.
  globalThis.fetch = fake;
}
