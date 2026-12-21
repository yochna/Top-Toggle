import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { getBookableCatalogue } from "@/lib/catalogue";
import { todayIn } from "@/lib/utils";
import { BookingWizard } from "@/components/booking/booking-wizard";
import type { SlotRow } from "@/components/booking/slot-picker";

export const metadata = { title: "New booking" };

type Named = { name: string };
const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? x[0] ?? null : x);

export default async function NewBookingPage() {
  const { membership } = await requirePermission("admin", "bookings.create_for_others");
  const sid = membership.society_id;
  const supabase = createClient();
  const [categories, { data: settings }, { data: slots }, { data: residents }] = await Promise.all([
    getBookableCatalogue(sid, true),
    supabase.from("society_settings").select("emergency_enabled, emergency_contact_phone").eq("society_id", sid).single(),
    supabase.rpc("booking_slots", { p_society_id: sid, p_from: todayIn(), p_days: 31 }),
    supabase.from("apartment_residents").select("member_id, full_name, apartment_id, apartments(number, buildings(name))").eq("society_id", sid).eq("status", "active").not("member_id", "is", null),
  ]);
  const flats = new Map<string, string>();
  for (const r of residents ?? []) {
    const a = one(r.apartments as unknown as { number: string; buildings: Named | Named[] } | null);
    if (a) flats.set(r.apartment_id, `${one(a.buildings)?.name ?? ""} · Flat ${a.number}`);
  }
  return (
    <div className="-mt-2">
      <h1 className="mb-2 text-2xl font-semibold">New booking</h1>
      <p className="mb-6 text-sm text-muted-foreground">Raise a request on behalf of a resident who called or walked in. Only residents who have signed up appear here.</p>
      <BookingWizard
        categories={categories}
        flats={Array.from(flats, ([apartmentId, label]) => ({ apartmentId, label })).sort((x, y) => x.label.localeCompare(y.label, undefined, { numeric: true }))}
        residents={(residents ?? []).map((r) => ({ memberId: r.member_id!, name: r.full_name, apartmentId: r.apartment_id }))}
        slots={(slots ?? []) as SlotRow[]}
        emergency={{ enabled: !!settings?.emergency_enabled, phone: settings?.emergency_contact_phone ?? null }}
        doneBase="/admin/bookings"
      />
    </div>
  );
}
