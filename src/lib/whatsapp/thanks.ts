import "server-only";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { readWhatsAppConfig, sendWhatsAppTemplate } from "./cloud";

/**
 * The thank-you after a completed job. The database queues it once per job and
 * only for customers who connected WhatsApp and haven't turned messages off.
 */
export function thanksTemplate(): { name: string; language: string } | null {
  const name = process.env.WHATSAPP_TEMPLATE_SERVICE_THANKS?.trim() ?? "";
  if (!readWhatsAppConfig(process.env) || !/^[a-z0-9_]{1,512}$/.test(name)) return null;
  return { name, language: process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || "en" };
}

export async function processThanks(limit = 20) {
  const counts = { sent: 0, failed: 0, pending: 0 };
  if (!hasServiceRole()) return counts;
  const db = createAdminClient();
  const { data, error } = await db.rpc("tt_claim_thanks", { p_limit: limit });
  if (error) {
    // Missing until its migration has run.
    if (!["PGRST202", "42883"].includes(error.code)) throw new Error(`thanks claim: ${error.message}`);
    return counts;
  }
  const cfg = readWhatsAppConfig(process.env), template = thanksTemplate();
  for (const m of (data ?? []) as { booking_id: string; wa_id: string }[]) {
    const r = cfg && template ? await sendWhatsAppTemplate(cfg, m.wa_id, template.name, template.language) : null;
    // A timeout may have been delivered, so only a clear refusal is tried again.
    const retry = !!r && !r.ok && r.retryable && /^\d{3}\b/.test(r.error);
    counts[!r ? "pending" : r.ok ? "sent" : "failed"]++;
    const { error: fe } = await db.rpc("tt_finish_thanks", {
      p_booking_id: m.booking_id, p_status: !r ? "pending_integration" : r.ok ? "sent" : "failed",
      p_message_id: r?.ok ? r.id : null, p_error: r && !r.ok ? r.error : r ? null : "WhatsApp template not set up", p_retry: retry,
    });
    if (fe) console.error("[thanks] finish", fe.message);
  }
  return counts;
}
