import "server-only";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { deliverAlertsSoon } from "@/lib/push/worker";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { imageType, type FeedbackKind, type FEEDBACK_STATUS } from "@/lib/validation/feedback";

type Input = { userId: string | null; kind: FeedbackKind; message: string; name?: string; contact?: string; page?: string; screenshot?: Uint8Array | null };
export type Submitted = { ok: true; reference: string } | { ok: false; error: string };

const DAY = 24 * 60 * 60_000;
const BUSY = "We already have several messages from you today. Our team will read them.";

/** Every message to our team goes through here: limits, image check, one row, one reference. */
export async function submitFeedback(f: Input): Promise<Submitted> {
  if (!hasServiceRole()) return { ok: false, error: "We can't take messages here right now." };
  const who = f.userId ? `u:${f.userId}` : `ip:${await clientIp()}`;
  if (!(await rateLimit(`feedback:${who}`, 8, DAY)) || !(await rateLimit("feedback:all", 500, DAY))) return { ok: false, error: BUSY };
  const db = createAdminClient();
  let path: string | null = null;
  if (f.screenshot) {
    const type = imageType(f.screenshot);
    if (!type) return { ok: false, error: "That file isn't a JPG, PNG or WebP picture." };
    path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${type.slice(6).replace("jpeg", "jpg")}`;
    const { error } = await db.storage.from("feedback").upload(path, f.screenshot, { contentType: type });
    if (error) {
      console.error("[feedback] upload", error.message);
      return { ok: false, error: "The picture didn't upload. Try again, or send your message without it." };
    }
  }
  const { data, error } = await db.rpc("tt_submit_feedback", { p_user_id: f.userId, p_kind: f.kind, p_message: f.message, p_name: f.name ?? "", p_contact: f.contact ?? "", p_page: f.page ?? "", p_screenshot: path });
  if (error) {
    if (path) await db.storage.from("feedback").remove([path]);
    if (error.code === "P0001") return { ok: false, error: error.message };
    console.error("[feedback]", error.code, error.message);
    return { ok: false, error: "Your message wasn't sent. Try again." };
  }
  deliverAlertsSoon();
  return { ok: true, reference: data as string };
}

export type MyFeedback = { reference: string; kind: FeedbackKind; message: string; status: keyof typeof FEEDBACK_STATUS; resolution: string | null; created_at: string; resolved_at: string | null };
export async function myFeedback(): Promise<MyFeedback[]> {
  const { data, error } = await (await createClient()).rpc("my_feedback");
  if (error) throw new Error(error.message);
  return (data ?? []) as MyFeedback[];
}
