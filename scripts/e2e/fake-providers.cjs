/**
 * TEST ONLY. Stands in for api.razorpay.com, graph.facebook.com, api.anthropic.com, api.resend.com and Google's Gemini and push services so the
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
  // The push library uses https.request, not fetch. Keeps the encrypted message so the test can open it.
  const https = require("node:https");
  const { EventEmitter } = require("node:events");
  const realRequest = https.request;
  https.request = function (...args) {
    const o = args[0];
    if ((o?.hostname ?? o?.host) !== "fcm.googleapis.com") return realRequest.apply(this, args);
    const req = new EventEmitter(), parts = [];
    req.write = (c) => parts.push(Buffer.from(c));
    req.setTimeout = req.destroy = () => req;
    req.end = () => setImmediate(() => {
      const s = load(), gone = /gone/.test(o.path);
      (s.pushes ??= []).push({ path: o.path, headers: o.headers, body: Buffer.concat(parts).toString("base64") });
      save(s);
      const res = Object.assign(new EventEmitter(), { statusCode: gone ? 410 : 201, headers: {} });
      args.at(-1)(res);
      setImmediate(() => { res.emit("data", Buffer.from("")); res.emit("end"); });
    });
    return req;
  };
  const real = globalThis.fetch;
  const read = (f, empty) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return empty; } };
  // Payments "made by the customer" come from the test in a file of their own, so neither side overwrites the other.
  const load = () => { const s = read(file, { orders: {}, payments: {}, refunds: {}, sent: [] }); s.payments = { ...read(`${file}.paid`, {}), ...s.payments }; return s; };
  const save = (s) => { fs.writeFileSync(`${file}.app`, JSON.stringify(s)); fs.renameSync(`${file}.app`, file); };
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
  const id = (p) => `${p}_${randomUUID().replace(/-/g, "").slice(0, 14)}`;
  const fake = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? input);
    if (url.host !== "api.razorpay.com" && url.host !== "graph.facebook.com" && url.host !== "api.anthropic.com" && url.host !== "api.resend.com" && url.host !== "generativelanguage.googleapis.com") return real(input, init);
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
    if (url.host === "generativelanguage.googleapis.com") {
      const asked = body.contents[0].parts[0].text, say = (parts, finishReason = "STOP") => json({ candidates: [{ content: { role: "model", parts }, finishReason }] });
      (s.gemini ??= []).push({ url: url.href, body }); save(s);
      if (/crash/.test(asked)) return json({ error: { code: 429, status: "RESOURCE_EXHAUSTED" } }, 429);
      // Answers about the screen only from the <screen> block, so a test sees whether it was sent.
      if (/<screen>/.test(asked) && /this image\?/.test(asked)) return say([{ text: /at least one is required/.test(asked) ? "A photo shows our team the problem, so the right Pro comes." : "I don't know." }]);
      if (/<screen>/.test(asked) && /urgent booking\?/.test(asked)) return say([{ text: /Type: standard/.test(asked) ? "Choose urgent for leaks or sparks. Otherwise a standard visit is fine." : "I don't know." }]);
      if (/my booking/.test(asked)) return say([{ functionCall: { name: "show_my_jobs", args: {} }, thoughtSignature: "x" }]);
      if (/am I paid/.test(asked)) return say([{ text: "Your payment has been received." }]);
      if (/furious/.test(asked)) return say([{ functionCall: { name: "hand_to_person", args: { danger: false } } }]);
      return say([{ text: "thinking", thought: true }, { text: "Tighten the tap **gently**, or book a Pro." }]);
    }
    if (url.host === "api.resend.com") {
      // Refuses the first attempt at every email to an address with "flaky" in it; accepts the next.
      const to = [body.to].flat()[0], key = new Headers(init.headers).get("Idempotency-Key");
      s.mails = s.mails ?? []; s.mailTries = s.mailTries ?? {};
      s.mailTries[key] = (s.mailTries[key] ?? 0) + 1;
      if (/flaky/.test(to) && s.mailTries[key] === 1) { save(s); return json({ message: "down" }, 500); }
      const m = { id: id("mail"), to, subject: body.subject, key };
      s.mails.push(m); save(s); return json({ id: m.id });
    }
    if (url.host === "graph.facebook.com" && !init?.body) return json({ display_phone_number: "+91 98765 00000", verified_name: "Test" });
    if (url.host === "graph.facebook.com") {
      const m = { id: `wamid.${randomUUID()}`, to: body.to, body: body.text?.body ?? `template:${body.template?.name}` };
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
