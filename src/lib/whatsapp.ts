import { WA_TEMPLATES, WaTemplateName, sanitizeTemplateParam } from "@/lib/whatsappTemplates";
import { toWhatsAppNumber } from "@/lib/waLinks";

export type WhatsAppSendResult = { ok: boolean; skipped?: boolean; error?: string };

/**
 * WhatsApp Cloud API (Meta). Server-side only.
 *   WHATSAPP_ACCESS_TOKEN      permanent system-user token
 *   WHATSAPP_PHONE_NUMBER_ID   the sending number's ID (not the phone number itself)
 *   WHATSAPP_API_VERSION       optional, default v21.0
 *   WHATSAPP_TEMPLATE_LANG     optional, default "en"
 * Without the first two, every send is skipped and callers fall back to SMS / in-app only.
 */
export function isWhatsAppConfigured(): boolean {
  return !!(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

export async function sendWhatsAppTemplate(params: {
  toPhone: string;
  template: WaTemplateName;
  params: Array<string | number | null | undefined>;
}): Promise<WhatsAppSendResult> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) return { ok: false, skipped: true, error: "WhatsApp not configured" };

  const def = WA_TEMPLATES[params.template];
  if (!def) return { ok: false, error: "Unknown template" };
  if (params.params.length !== def.paramCount) {
    return { ok: false, error: `Template ${def.name} needs ${def.paramCount} values` };
  }
  const to = toWhatsAppNumber(params.toPhone);
  if (!to) return { ok: false, error: "Invalid phone number" };

  const values = params.params.map((p) => sanitizeTemplateParam(p));
  const components: any[] = [
    { type: "body", parameters: values.map((text) => ({ type: "text", text })) },
  ];
  if (def.codeButton) {
    // Authentication templates repeat the code in the "copy code" button.
    components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: values[0] }] });
  }

  try {
    const version = process.env.WHATSAPP_API_VERSION || "v21.0";
    const res = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(phoneId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: def.name,
          language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
          components,
        },
      }),
    });
    if (!res.ok) {
      const t = await res.text();
      return { ok: false, error: t.slice(0, 300) };
    }
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || "WhatsApp send failed" };
  }
}
