import "server-only";
import { createClient } from "@/lib/supabase/server";

export type NotificationRow = { id: string; event: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string };

/**
 * Unread notifications for one portal (RLS: own rows only). Layouts pass the
 * promise on without waiting, so the badge never holds up the page.
 */
export async function unreadCount(prefix: string): Promise<number> {
  const { count } = await (await createClient()).from("notifications").select("id", { count: "exact", head: true }).is("read_at", null).like("link", `${prefix}%`);
  return count ?? 0;
}

/** Notifications, optionally only those whose link starts with a portal prefix. */
export async function getNotifications(limit = 100, linkPrefix?: string): Promise<NotificationRow[]> {
  let q = (await createClient()).from("notifications").select("id, event, title, body, link, read_at, created_at").order("created_at", { ascending: false }).limit(limit);
  if (linkPrefix) q = q.like("link", `${linkPrefix}%`);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Whether the signed-in user receives notification emails (default on). */
export async function emailEnabled(userId: string): Promise<boolean> {
  const { data } = await (await createClient()).from("notification_preferences").select("enabled").eq("user_id", userId).eq("channel", "email").eq("event", "*").maybeSingle();
  return data?.enabled ?? true;
}
