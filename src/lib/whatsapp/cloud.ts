import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Official WhatsApp Business Platform (Meta Cloud API) client. Pure: env and
 * fetch are passed in so it can be unit tested.
 * Docs: https://developers.facebook.com/docs/whatsapp/cloud-api
 */
export type WhatsAppConfig = { phoneNumberId: string; accessToken: string; appSecret: string; verifyToken: string; apiVersion: string };

/** All five settings or nothing: a half-configured webhook must not accept messages. */
export function readWhatsAppConfig(env: Record<string, string | undefined>): WhatsAppConfig | null {
  const v = (k: string) => env[k]?.trim() ?? "";
  const cfg = { phoneNumberId: v("WHATSAPP_PHONE_NUMBER_ID"), accessToken: v("WHATSAPP_ACCESS_TOKEN"), appSecret: v("WHATSAPP_APP_SECRET"), verifyToken: v("WHATSAPP_VERIFY_TOKEN"), apiVersion: v("WHATSAPP_API_VERSION") };
  if (!/^\d+$/.test(cfg.phoneNumberId) || !/^v\d+\.\d+$/.test(cfg.apiVersion) || !cfg.accessToken || !cfg.appSecret || !cfg.verifyToken) return null;
  return cfg;
}

/** X-Hub-Signature-256: "sha256=" + HMAC-SHA256(raw body, app secret). */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header ?? "");
  if (!m || !appSecret) return false;
  return timingSafeEqual(createHmac("sha256", appSecret).update(rawBody, "utf8").digest(), Buffer.from(m[1], "hex"));
}

export function sameSecret(got: string | null, want: string): boolean {
  if (!got || !want) return false;
  const h = (s: string) => createHmac("sha256", "compare").update(s).digest();
  return timingSafeEqual(h(got), h(want));
}

export type InboundMessage = { id: string; waId: string; text: string };
export type StatusUpdate = { id: string; status: "sent" | "delivered" | "read" | "failed"; error: string | null };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Reads a verified webhook body. Ignores events for other numbers on the same app. */
export function parseWhatsAppWebhook(rawBody: string, phoneNumberId: string): { messages: InboundMessage[]; statuses: StatusUpdate[] } | null {
  let j: Json;
  try {
    j = obj(JSON.parse(rawBody));
  } catch {
    return null;
  }
  if (j.object !== "whatsapp_business_account") return null;
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  for (const e of arr(j.entry)) for (const c of arr(obj(e).changes)) {
    const v = obj(obj(c).value);
    if (str(obj(v.metadata).phone_number_id) !== phoneNumberId) continue;
    for (const raw of arr(v.messages)) {
      const m = obj(raw);
      const waId = str(m.from), id = str(m.id), type = str(m.type);
      if (!/^[1-9]\d{7,14}$/.test(waId) || !id || type === "reaction" || type === "system") continue;
      const i = obj(m.interactive);
      const text = type === "text" ? str(obj(m.text).body)
        : type === "button" ? str(obj(m.button).text)
        : type === "interactive" ? str(obj(i.button_reply).title) || str(obj(i.list_reply).title)
        : [`[${type || "message"}]`, str(obj(m[type]).caption)].filter(Boolean).join(" ");
      if (text.trim()) messages.push({ id, waId, text: text.trim().slice(0, 4096) });
    }
    for (const raw of arr(v.statuses)) {
      const s = obj(raw);
      const status = str(s.status) as StatusUpdate["status"];
      if (!str(s.id) || !["sent", "delivered", "read", "failed"].includes(status)) continue;
      const err = obj(arr(s.errors)[0]);
      statuses.push({ id: str(s.id), status, error: err.code ? `${err.code} ${str(err.title)}`.trim() : null });
    }
  }
  return { messages, statuses };
}

export type SendResult = { ok: true; id: string } | { ok: false; error: string; retryable: boolean };

/** Reads the number's own profile: proves the token, number id and API version without messaging anyone. */
export async function checkWhatsAppNumber(cfg: WhatsAppConfig, fetchImpl: typeof fetch = fetch): Promise<{ ok: true; number: string } | { ok: false; error: string }> {
  try {
    const res = await fetchImpl(`https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}?fields=display_phone_number,verified_name`, {
      headers: { Authorization: `Bearer ${cfg.accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(10_000),
    });
    const j = obj(await res.json().catch(() => null));
    if (res.ok && str(j.display_phone_number)) return { ok: true, number: [str(j.display_phone_number), str(j.verified_name)].filter(Boolean).join(" · ") };
    return { ok: false, error: `${res.status} ${str(obj(j.error).message)}`.trim().slice(0, 300) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Network error" };
  }
}

/** An approved template: the only thing Meta lets a business send first. */
export const sendWhatsAppTemplate = (cfg: WhatsAppConfig, to: string, name: string, language: string, fetchImpl: typeof fetch = fetch) =>
  send(cfg, { to, type: "template", template: { name, language: { code: language } } }, fetchImpl);

/** Free-form text. Meta allows this only within 24 hours of the customer's last message. */
export const sendWhatsAppText = (cfg: WhatsAppConfig, to: string, body: string, fetchImpl: typeof fetch = fetch) =>
  send(cfg, { to, type: "text", text: { body: body.slice(0, 4096), preview_url: false } }, fetchImpl);

async function send(cfg: WhatsAppConfig, message: Json, fetchImpl: typeof fetch): Promise<SendResult> {
  try {
    const res = await fetchImpl(`https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...message }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const j = obj(await res.json().catch(() => null));
    const id = str(obj(arr(j.messages)[0]).id);
    if (res.ok && id) return { ok: true, id };
    const e = obj(j.error);
    return { ok: false, error: `${res.status} ${e.code ?? ""} ${str(e.message)}`.trim().slice(0, 300), retryable: res.status === 429 || res.status >= 500 };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Network error", retryable: true };
  }
}
