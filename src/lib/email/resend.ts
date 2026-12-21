/** Minimal Resend client (https://resend.com/docs/api-reference/emails/send-email). */
export type SendResult = { ok: true; id: string } | { ok: false; error: string; retryable: boolean };

export async function sendWithResend(
  opts: { apiKey: string; from: string; to: string; subject: string; html: string; text: string; idempotencyKey?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<SendResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        "Content-Type": "application/json",
        ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : {}),
      },
      body: JSON.stringify({ from: opts.from, to: [opts.to], subject: opts.subject, html: opts.html, text: opts.text }),
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (res.ok && json.id) return { ok: true, id: json.id };
    return { ok: false, error: `${res.status} ${json.name ?? ""} ${json.message ?? ""}`.trim(), retryable: res.status === 429 || res.status >= 500 };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), retryable: true };
  } finally {
    clearTimeout(timer);
  }
}
