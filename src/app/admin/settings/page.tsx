import Link from "next/link";
import { requirePermission, requirePortal } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/misc";
import { HolidaysPanel, ProfileForm, RolesMatrix, SchedulingForm, TeamPanel, type StaffRow } from "@/components/admin/settings";
import { todayIn } from "@/lib/utils";
import { emailConfigured } from "@/lib/email/worker";
import { IntegrationsPanel } from "@/components/admin/integrations";

export const metadata = { title: "Settings" };

const TABS = [
  { key: "profile", label: "Society", perm: "society.manage" },
  { key: "scheduling", label: "Scheduling", perm: "society.manage" },
  { key: "holidays", label: "Holidays", perm: "society.manage" },
  { key: "team", label: "Team", perm: "roles.manage" },
  { key: "roles", label: "Roles & permissions", perm: "roles.manage" },
  { key: "integrations", label: "Integrations", perm: "society.manage" },
] as const;

export default async function SettingsPage({ searchParams }: { searchParams: { tab?: string } }) {
  const session = await requirePortal("admin");
  const tabs = TABS.filter((t) => session.can(t.perm));
  if (!tabs.length) await requirePermission("admin", "society.manage"); // redirects with a clear message
  const tab = tabs.find((t) => t.key === searchParams.tab) ?? tabs[0];
  const sid = session.membership.society_id;
  const supabase = createClient();

  let body: React.ReactNode = null;
  if (tab.key === "profile") {
    const { data: s } = await supabase.from("societies").select("name, address_line, city, state, pincode, contact_email, contact_phone").eq("id", sid).single();
    body = (
      <ProfileForm
        readOnly={false}
        initial={{ name: s?.name ?? "", addressLine: s?.address_line ?? "", city: s?.city ?? "", state: s?.state ?? "", pincode: s?.pincode ?? "", contactEmail: s?.contact_email ?? "", contactPhone: s?.contact_phone ?? "" }}
      />
    );
  } else if (tab.key === "scheduling") {
    const { data: st, error } = await supabase.from("society_settings").select("*").eq("society_id", sid).single();
    if (error) throw new Error(error.message);
    body = (
      <SchedulingForm
        readOnly={false}
        initial={{
          workingDays: st.working_days,
          workStart: String(st.work_start).slice(0, 5),
          workEnd: String(st.work_end).slice(0, 5),
          slotMinutes: st.slot_minutes,
          maxBookingsPerSlot: st.max_bookings_per_slot,
          bookingHorizonDays: st.booking_horizon_days,
          cancelCutoffHours: st.cancel_cutoff_hours,
          rescheduleCutoffHours: st.reschedule_cutoff_hours,
          emergencyEnabled: st.emergency_enabled,
          emergencyContactPhone: st.emergency_contact_phone ?? "",
          shareBookingsWithHousehold: st.share_bookings_with_household,
          techniciansSetOwnAvailability: st.technicians_set_own_availability,
        }}
      />
    );
  } else if (tab.key === "integrations") {
    const { data: stats } = await supabase.rpc("email_delivery_stats", { p_society_id: sid, p_days: 7 });
    body = <IntegrationsPanel emailConfigured={emailConfigured()} cronConfigured={Boolean(process.env.CRON_SECRET)} stats={(stats ?? []) as { status: string; total: number; last_error: string | null }[]} />;
  } else if (tab.key === "holidays") {
    const { data: hs } = await supabase.from("society_holidays").select("id, holiday_on, name, allows_emergency").eq("society_id", sid).gte("holiday_on", todayIn()).order("holiday_on");
    body = <HolidaysPanel readOnly={false} holidays={(hs ?? []).map((h) => ({ id: h.id, holidayOn: h.holiday_on, name: h.name, allowsEmergency: h.allows_emergency }))} />;
  } else if (tab.key === "team") {
    const { data: ur, error } = await supabase
      .from("user_roles")
      .select("member_id, roles!inner(key, name), society_members!inner(user_id, status)")
      .eq("society_id", sid)
      .in("roles.key", ["society_admin", "helpdesk"]);
    if (error) throw new Error(error.message);
    type R = { roles: { key: string; name: string }; society_members: { user_id: string; status: string } };
    const rows = (ur ?? []) as unknown as R[];
    const ids = Array.from(new Set(rows.map((r) => r.society_members.user_id)));
    const { data: profiles } = ids.length ? await supabase.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
    const staff: StaffRow[] = ids.map((id) => {
      const p = (profiles ?? []).find((x) => x.id === id);
      return {
        userId: id,
        name: p?.full_name || p?.email || "Invited user",
        email: p?.email ?? null,
        roles: rows.filter((r) => r.society_members.user_id === id).map((r) => r.roles),
        isMe: id === session.ctx.userId,
      };
    });
    staff.sort((a, b) => a.name.localeCompare(b.name));
    body = <TeamPanel staff={staff} />;
  } else {
    const [{ data: roles }, { data: perms }, { data: rp }] = await Promise.all([
      supabase.from("roles").select("id, key, name").eq("society_id", sid).order("created_at"),
      supabase.from("permissions").select("key, description").order("key"),
      supabase.from("role_permissions").select("role_id, permission_key, roles!inner(society_id)").eq("roles.society_id", sid),
    ]);
    const order = ["society_admin", "helpdesk", "technician", "resident"];
    const cols = (roles ?? [])
      .sort((a, b) => (order.indexOf(a.key) + 99) % 99 - ((order.indexOf(b.key) + 99) % 99))
      .map((r) => ({ id: r.id, key: r.key, name: r.name, permissions: (rp ?? []).filter((x) => x.role_id === r.id).map((x) => x.permission_key) }));
    body = <RolesMatrix roles={cols} permissions={perms ?? []} />;
  }

  return (
    <>
      <PageHeader title="Settings" description="How your society runs on Tap & Toggle." />
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b text-sm" aria-label="Settings sections">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/admin/settings?tab=${t.key}`}
            aria-current={t.key === tab.key ? "page" : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 ${t.key === tab.key ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {body}
    </>
  );
}
