import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { ProStatus } from "@/lib/auth/context";

export type MembershipStatus = "pending" | "approved" | "rejected" | "suspended" | "revoked";
export const MEMBERSHIP: Record<MembershipStatus, readonly [string, "amber" | "green" | "red" | "neutral"]> = {
  pending: ["Being checked", "amber"], approved: ["Approved", "green"], rejected: ["Not approved", "red"], suspended: ["Paused", "red"], revoked: ["Withdrawn", "neutral"],
};
export const SOCIETY_EVENT: Record<string, string> = {
  applied: "Applied", accepted_invite: "Accepted the invite and applied", prechecked: "Checks filled in when they were added", approve: "Approved", reject: "Not approved", suspend: "Approval paused", reinstate: "Approval restored", revoke: "Approval withdrawn",
  reopen: "Checks started again", check_verified: "Check passed", check_rejected: "Check failed", check_pending: "Check cleared", back_to_pending: "Back to being checked", new_check: "New check to do",
};

export type MySocieties = {
  cleared: boolean;
  memberships: { id: string; society_id: string; name: string; area: string; city: string; status: MembershipStatus; reason: string | null; applied_at: string; decided_at: string | null; left: string[] }[];
  invites: { society_id: string; name: string; area: string }[];
};
export type SocietyOverview = {
  counts: Partial<Record<MembershipStatus, number>>;
  jobs: { active: number; completed: number; completed_30d: number };
  pros: { id: string; name: string; photo_path: string | null; status: MembershipStatus; applied_at: string; decided_at: string | null; added_by_admin: boolean; account_status: ProStatus; cleared: boolean; left: number; skills: string[]; jobs: number; rating: number | null }[];
  invites: { id: string; name: string; phone: string; created_at: string; token: string; verified: boolean }[];
  activity: { id: number; membership_id: string; pro: string; event: string; note: string | null; created_at: string; actor: string | null }[];
};
export type SocietyProDetail = {
  id: string; society_id: string; society: string; status: MembershipStatus; reason: string | null; notes: string | null; applied_at: string; decided_at: string | null; added_by_admin: boolean; cleared: boolean;
  pro: { id: string; name: string; phone: string; photo_path: string | null; bio: string | null; experience_years: number; area: string | null; pincode: string; status: ProStatus; taking_jobs: boolean; rating: number | null; ratings: number; skills: string[] };
  documents: { id: string; kind: string; state: "pending" | "verified" | "rejected"; note: string | null; created_at: string }[];
  checks: { key: string; label: string; help: string; required: boolean; state: "pending" | "verified" | "rejected" | null; note: string | null; checked_at: string | null; checked_by: string | null }[];
  events: { id: number; event: string; note: string | null; created_at: string; actor: string | null }[];
  jobs: { reference: string; service: string; status: import("@/lib/bookings").BookingStatus; preferred_start: string; closed_at: string | null; rating: number | null }[];
};
export type AdminSociety = { id: string; name: string; area: string; city: string; pincode: string; address: string | null; is_active: boolean; approved: number; pending: number; jobs: number; admins: { name: string | null; email: string }[] };
export type ProSocieties = { cleared: boolean; memberships: { id: string; name: string; status: MembershipStatus; reason: string | null; decided_at: string | null; left: string[] }[] };
export type CheckItem = { key: string; label: string; help: string; is_required: boolean; is_active: boolean; is_critical: boolean; display_order: number };

export type SocietyRequest = { id: string; contact_name: string; position: string; phone: string; email: string; created_at: string; name: string; area: string; city: string; pincode: string; is_new: boolean; admins: number };
export type MySocietyRequest = { status: "pending" | "approved" | "rejected"; reason: string | null; name: string };

async function read<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await (await createClient()).rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export type SocietyInvite = { society_id: string; society: string; area: string; pincode: string; name: string; phone: string; skills: string[]; verified: boolean; experience_years: number | null; base_area: string | null; base_pincode: string | null };
/** The society admin's link. Null when it is used, removed, too old or someone else's. */
export async function openSocietyInvite(token: string | undefined): Promise<SocietyInvite | null> {
  return token && /^[0-9a-f-]{36}$/.test(token) ? read<SocietyInvite | null>("open_society_invite", { p_token: token }) : null;
}

/** Where the signed-in Pro has applied, and who has invited them. */
export const getMySocieties = () => read<MySocieties>("my_societies");
export const getSocietyOverview = (id: string) => read<SocietyOverview>("society_overview", { p_society_id: id });
/** Null when this person may not see that Pro, so a guessed link looks like a missing page. */
export async function getSocietyPro(id: string): Promise<SocietyProDetail | null> {
  const { data, error } = await (await createClient()).rpc("society_pro_detail", { p_membership_id: id });
  if (error?.code === "42501") return null;
  if (error) throw new Error(error.message);
  return data as SocietyProDetail | null;
}
export const listAdminSocieties = async () => (await read<AdminSociety[] | null>("society_admin_list")) ?? [];
export const getProSocieties = (proId: string) => read<ProSocieties>("pro_societies", { p_pro_id: proId });

export const listSocietyRequests = async () => (await read<SocietyRequest[] | null>("society_access_waiting")) ?? [];
/** The signed-in person's latest request to manage a society. Our team can read everyone's, so it asks for their own. */
export async function getMySocietyRequest(userId: string): Promise<MySocietyRequest | null> {
  const { data, error } = await (await createClient()).from("society_access_requests").select("status, reason, name, society:society_id(name)").eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  const s = data?.society as unknown as { name: string } | null;
  return data && { status: data.status, reason: data.reason, name: s?.name ?? data.name ?? "your society" };
}

/** Societies a Pro can apply to (RLS: active ones). */
export async function listSocieties(): Promise<{ id: string; name: string; area: string; city: string; pincode: string }[]> {
  const { data, error } = await (await createClient()).from("society").select("id, name, area, city, pincode").eq("is_active", true).order("name").limit(500);
  if (error) throw new Error(error.message);
  return data ?? [];
}
export async function listCheckItems(): Promise<CheckItem[]> {
  const { data, error } = await (await createClient()).from("verification_items").select("key, label, help, is_required, is_active, is_critical, display_order").order("display_order");
  if (error) throw new Error(error.message);
  return data ?? [];
}
export async function proPhotoUrl(path: string | null): Promise<string | null> {
  return path ? (await createClient()).storage.from("pro-photos").getPublicUrl(path).data.publicUrl : null;
}

/** What society admins must check. The public page shows the names. The list is edited in Admin, so it is read, not written there. */
export const getRequiredChecks = unstable_cache(
  async (): Promise<{ key: string; label: string; help: string }[]> => {
    const { data, error } = await createAdminClient().from("verification_items").select("key, label, help").eq("is_active", true).eq("is_required", true).order("display_order");
    if (error) throw new Error(error.message);
    return data ?? [];
  },
  ["required-checks"],
  { revalidate: 300, tags: ["catalogue"] },
);
