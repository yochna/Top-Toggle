"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, type ActionResult } from "@/lib/actions";

/** Marks the given notifications (or all unread in the active society) as read. */
export async function markNotificationsRead(ids?: string[]): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = z.array(z.string().uuid()).max(200).optional().safeParse(ids);
  if (!p.success) return fail("Invalid request.");
  let q = createClient()
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("society_id", a.auth.societyId)
    .eq("user_id", a.auth.ctx.userId)
    .is("read_at", null);
  if (p.data?.length) q = q.in("id", p.data);
  const { error } = await q;
  if (error) return fromDbError(error);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setEmailPreference(enabled: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (typeof enabled !== "boolean") return fail("Invalid request.");
  const { error } = await createClient()
    .from("notification_preferences")
    .upsert({ user_id: a.auth.ctx.userId, channel: "email", event: "*", enabled, updated_at: new Date().toISOString() }, { onConflict: "user_id,channel,event" });
  if (error) return fromDbError(error);
  revalidatePath("/", "layout");
  return { ok: true, message: enabled ? "Email updates on." : "Email updates off." };
}
