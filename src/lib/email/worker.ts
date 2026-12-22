import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { publicEnv } from "@/lib/env";
import { renderNotificationEmail } from "./template";
import { sendWithResend } from "./resend";

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.NOTIFICATIONS_FROM_EMAIL);

type Claimed = { delivery_id: string; attempts: number; to_email: string | null; to_name: string | null; title: string; body: string; link: string | null; business_name: string | null };

const BATCH = 5;

/**
 * Sends queued notification emails. Without Resend configured, claimed rows
 * are marked pending_integration (never reported as sent).
 */
export async function processEmailQueue({ limit = 50, budgetMs = 20_000 } = {}) {
  const admin = createAdminClient();
  const started = Date.now();
  const counts = { claimed: 0, sent: 0, failed: 0, pending_integration: 0, skipped: 0 };
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFICATIONS_FROM_EMAIL;

  // Small batches: claiming uses up one of an email's five tries, so take only
  // what this run has time to send.
  while (counts.claimed < limit && Date.now() - started < budgetMs) {
    const { data, error } = await admin.rpc("tt_claim_email_batch", { p_limit: Math.min(BATCH, limit - counts.claimed) });
    if (error) throw new Error(`claim failed: ${error.message}`);
    const rows = (data ?? []) as Claimed[];
    if (!rows.length) break;
    counts.claimed += rows.length;
    for (const r of rows) {
      let status: "sent" | "failed" | "pending_integration" | "skipped";
      let messageId: string | null = null;
      let err: string | null = null;
      if (!r.to_email) {
        status = "skipped"; err = "no email address";
      } else if (!apiKey || !from) {
        status = "pending_integration"; err = !apiKey ? "RESEND_API_KEY not set" : "NOTIFICATIONS_FROM_EMAIL not set";
      } else {
        const mail = renderNotificationEmail({ title: r.title, body: r.body, link: r.link, businessName: r.business_name, toName: r.to_name }, publicEnv.appUrl());
        const res = await sendWithResend({ apiKey, from, to: r.to_email, ...mail, idempotencyKey: r.delivery_id });
        if (res.ok) { status = "sent"; messageId = res.id; }
        else { status = "failed"; err = res.error; }
      }
      counts[status]++;
      const { error: fe } = await admin.rpc("tt_finish_delivery", { p_id: r.delivery_id, p_status: status, p_provider: status === "sent" || status === "failed" ? "resend" : null, p_message_id: messageId, p_error: err });
      if (fe) console.error("[email] finish failed", fe.message);
    }
  }
  return counts;
}
