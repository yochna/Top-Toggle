import { SITE_CONFIG } from "@/config/site";

type WhatsAppSendResult = { ok: boolean; skipped?: boolean; error?: string };

function getAppBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

export async function sendWhatsAppTemplateOrText(params: {
  toPhone: string; // 10-digit or with country code
  body: string;
}) : Promise<WhatsAppSendResult> {
  const token = process.env.WHATSAPP_CLOUD_API_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) {
    return { ok: false, skipped: true, error: "WhatsApp Cloud API not configured" };
  }

  const to = params.toPhone.replace(/[^0-9]/g, "");
  const normalized = to.length === 10 ? `91${to}` : to;

  try {
    const res = await fetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: normalized,
        type: "text",
        text: { body: params.body.slice(0, 4000) },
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

export function buildBookingReceivedMessage(args: {
  name: string;
  jobId: string;
  service: string;
  societyName: string;
  flatNo?: string;
}) {
  const shortId = args.jobId.slice(0, 8);
  const trackUrl = `${getAppBaseUrl()}/track/${args.jobId}`;
  return `Hi ${args.name}, your Tap & Toggle ${args.service} request (#${shortId}) for ${args.societyName}${args.flatNo ? `, ${args.flatNo}` : ""} was received. We'll share a free estimate on WhatsApp shortly. Track: ${trackUrl}`;
}