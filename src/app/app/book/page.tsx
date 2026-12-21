import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { getMyApartments } from "@/lib/resident";
import { getBookableCatalogue } from "@/lib/catalogue";
import { todayIn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/misc";
import { BookingWizard } from "@/components/booking/booking-wizard";
import type { SlotRow } from "@/components/booking/slot-picker";

export const metadata = { title: "Book a service" };

export default async function BookPage({ searchParams }: { searchParams: { service?: string } }) {
  const { membership } = await requirePermission("resident", "bookings.create");
  const sid = membership.society_id;
  const supabase = createClient();
  const [apartments, categories, { data: settings }, { data: slots, error }] = await Promise.all([
    getMyApartments(sid, membership.member_id),
    getBookableCatalogue(sid, false),
    supabase.from("society_settings").select("emergency_enabled, emergency_contact_phone, booking_horizon_days").eq("society_id", sid).single(),
    supabase.rpc("booking_slots", { p_society_id: sid, p_from: todayIn(), p_days: 31 }),
  ]);
  if (error) throw new Error(error.message);
  if (!apartments.length) {
    return <EmptyState title="Your flat isn't linked yet" description="Ask the society office to add you to your apartment, then you can raise requests here." />;
  }
  if (!categories.length) {
    return <EmptyState title="No services available" description="Your society hasn't switched on any services yet." />;
  }
  return (
    <BookingWizard
      categories={categories}
      flats={apartments.map((a) => ({ apartmentId: a.apartmentId, label: `${a.building} · Flat ${a.number}` }))}
      slots={(slots ?? []) as SlotRow[]}
      initialCategory={searchParams.service}
      emergency={{ enabled: !!settings?.emergency_enabled, phone: settings?.emergency_contact_phone ?? null }}
      doneBase="/app/requests"
    />
  );
}
