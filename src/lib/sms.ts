export type SmsSendResult = { ok: boolean; skipped?: boolean; error?: string };

function normalizeIndianPhone(phone: string): string {
  const digits = (phone || "").replace(/[^0-9]/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  if (digits.startsWith("+")) return digits;
  return `+${digits}`;
}

/**
 * Sends an SMS via Twilio if configured.
 * Required env vars: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SMS_FROM
 */
export function isSmsConfigured(): boolean {
  return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_SMS_FROM);
}

export async function sendSms(params: {
  toPhone: string;
  body: string;
}): Promise<SmsSendResult> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_SMS_FROM;

  if (!sid || !token || !from) {
    return { ok: false, skipped: true, error: "SMS not configured" };
  }

  const to = normalizeIndianPhone(params.toPhone);
  try {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
    const form = new URLSearchParams();
    form.set("To", to);
    form.set("From", from);
    form.set("Body", params.body.slice(0, 1600));

    const auth = Buffer.from(`${sid}:${token}`).toString("base64");
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    });

    if (!res.ok) {
      const t = await res.text();
      return { ok: false, error: t.slice(0, 300) };
    }
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || "SMS send failed" };
  }
}
