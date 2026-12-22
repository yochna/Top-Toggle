import "server-only";
import { createClient } from "@/lib/supabase/server";

/**
 * Notes in the audit log that a staff member opened private details. Written as
 * the staff member, so the database records who; a failure is logged here and
 * never blocks the page.
 */
export async function logPrivateView(kind: "job" | "customers" | "pro" | "pro_document" | "export" | "whatsapp", id?: string | null, note?: string) {
  const { error } = await (await createClient()).rpc("log_private_view", { p_kind: kind, p_id: id ?? null, p_note: note ?? null });
  if (error) console.error("[audit] view not recorded", kind, error.code, error.message);
}
