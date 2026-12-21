import { requireCustomer } from "@/lib/auth/context";
import { getCatalogue } from "@/lib/catalogue";
import { addressSummary, getPublicSettings, listAddresses } from "@/lib/customer";
import { createClient } from "@/lib/supabase/server";
import { todayIn } from "@/lib/utils";
import { BookingWizard } from "@/components/booking/booking-wizard";
import type { SlotRow } from "@/lib/actions/bookings";

export const metadata = { title: "Post a job" };

export default async function BookPage({ searchParams }: { searchParams: { service?: string } }) {
  await requireCustomer();
  const [cats, addresses, settings, slots] = await Promise.all([
    getCatalogue(),
    listAddresses(),
    getPublicSettings(),
    createClient().rpc("booking_slots", { p_from: todayIn(), p_days: 14 }),
  ]);
  if (slots.error) throw new Error(slots.error.message);
  return (
    <BookingWizard
      categories={cats}
      addresses={addresses.map((a) => ({ id: a.id, label: a.label, summary: addressSummary(a), served: a.served, isDefault: a.is_default }))}
      slots={(slots.data ?? []) as SlotRow[]}
      initialCategory={searchParams.service}
      emergency={{ enabled: settings.emergencyEnabled, phone: settings.supportPhone }}
    />
  );
}
