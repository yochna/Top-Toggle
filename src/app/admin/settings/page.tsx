import { requireStaff } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/misc";
import { HolidayForm, RemoveHoliday, SettingsForm } from "@/components/admin/settings";
import { AutoApproveForm, type AutoIssue } from "@/components/admin/auto-approve";
import { fmtDate } from "@/lib/bookings";
import { todayIn } from "@/lib/utils";
import { INTEGRATIONS } from "@/lib/integrations";
import { TestIntegration } from "@/components/admin/test-integration";

export const metadata = { title: "Settings" };

export default async function AdminSettings() {
  await requireStaff("settings.manage");
  const s = await createClient();
  const [{ data: st, error }, { data: holidays }, { data: cats }, { data: subs }, { data: prices }] = await Promise.all([
    s.from("app_settings").select("*").single(),
    s.from("holidays").select("holiday_on, name").gte("holiday_on", todayIn()).order("holiday_on"),
    s.from("service_categories").select("id, name").eq("is_active", true).order("display_order"),
    s.from("service_subcategories").select("id, category_id, name").eq("is_active", true).eq("is_other", false).order("display_order"),
    s.from("service_pricing").select("category_id, subcategory_id, pricing_type, amount").eq("is_active", true),
  ]);
  if (error) throw new Error(error.message);
  // The same choice as the database: the problem's own price, else the service's.
  const issues: AutoIssue[] = (cats ?? []).flatMap((c) => (subs ?? []).filter((x) => x.category_id === c.id).flatMap((x) => {
    const p = prices?.find((r) => r.subcategory_id === x.id) ?? prices?.find((r) => r.category_id === c.id && !r.subcategory_id);
    return p?.pricing_type === "fixed" && Number(p.amount) > 0 ? [{ id: x.id, service: c.name, name: x.name, price: Number(p.amount) }] : [];
  }));
  return (
    <div className="max-w-4xl space-y-8">
      <PageHeader title="Settings" description="Applies to new jobs straight away." />
      <SettingsForm initial={{
        businessName: st.business_name, supportPhone: st.support_phone ?? "", supportEmail: st.support_email ?? "", businessUpiId: st.business_upi_id === undefined ? undefined : st.business_upi_id ?? "",
        workingDays: st.working_days, workStart: st.work_start, workEnd: st.work_end, slotMinutes: st.slot_minutes,
        maxBookingsPerSlot: st.max_bookings_per_slot, bookingHorizonDays: st.booking_horizon_days, emergencyEnabled: st.emergency_enabled, unclaimedAlertMinutes: st.unclaimed_alert_minutes,
        lateAlertMinutes: st.late_alert_minutes, overrunAlertMinutes: st.overrun_alert_minutes, paymentAlertMinutes: st.payment_alert_minutes, unsettledAlertHours: st.unsettled_alert_hours,
        travelBufferMinutes: st.travel_buffer_minutes, slotLeadMinutes: st.slot_lead_minutes, defaultRadiusKm: Number(st.default_radius_km), maxRadiusKm: Number(st.max_radius_km),
      }} />

      {st.auto_approve !== undefined && <AutoApproveForm issues={issues} initial={{ on: st.auto_approve, max: Number(st.auto_approve_max), knownOnly: st.auto_approve_known_only, issues: st.auto_approve_issues }} />}

      <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Holidays</h2>
        <p className="text-sm text-muted-foreground">No booking windows are offered on these days.</p>
        <HolidayForm />
        <ul className="divide-y text-sm">
          {(holidays ?? []).map((h) => <li key={h.holiday_on} className="flex items-center gap-3 py-2"><span className="flex-1">{fmtDate(`${h.holiday_on}T12:00:00Z`)}, {h.name}</span><RemoveHoliday day={h.holiday_on} /></li>)}
        </ul>
      </section>

      <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Integrations</h2>
        <ul className="divide-y text-sm">
          {INTEGRATIONS.map((i) => (
            <li key={i.name} className="flex items-start gap-3 py-2.5">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.configured ? "bg-primary" : "bg-amber-500"}`} aria-hidden />
              <span className="flex-1"><span className="font-medium">{i.name}</span> <span className="text-muted-foreground">· {i.configured ? "configured" : "pending"}</span><span className="block text-muted-foreground">{i.note}</span>
                {!!i.missing?.length && <span className="mt-1 block">Add in Vercel, then redeploy: {i.missing.map((k) => <code key={k} className="mr-1.5 rounded bg-muted px-1.5 py-0.5 text-xs">{k}</code>)}</span>}
                {i.webhook && <span className="mt-1 block text-muted-foreground">Webhook URL: <code className="select-all break-all rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">{i.webhook}</code></span>}
              </span>
              {i.test && i.configured && <TestIntegration id={i.test} name={i.name} />}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
