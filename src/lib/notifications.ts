import "server-only";
import { createClient } from "@/lib/supabase/server";

export type NotificationRow = { id: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string };

/** Unread in-app notifications for the signed-in user in one society (RLS: own rows only). */
export async function unreadCount(societyId: string): Promise<number> {
  const { count } = await createClient()
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("society_id", societyId)
    .is("read_at", null);
  return count ?? 0;
}

export async function getNotifications(societyId: string, limit = 100): Promise<NotificationRow[]> {
  const { data, error } = await createClient()
    .from("notifications")
    .select("id, title, body, link, read_at, created_at")
    .eq("society_id", societyId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Whether the signed-in user receives notification emails (default on). */
export async function emailEnabled(userId: string): Promise<boolean> {
  const { data } = await createClient().from("notification_preferences").select("enabled").eq("user_id", userId).eq("channel", "email").eq("event", "*").maybeSingle();
  return data?.enabled ?? true;
}
