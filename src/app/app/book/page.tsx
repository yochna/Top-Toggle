import { requireCustomer } from "@/lib/auth/context";
import { resolveBookLink } from "@/lib/book-link";
import { getCatalogue } from "@/lib/catalogue";
import { currentVisitCharge } from "@/lib/visit-fee";
import { addressSummary, getPublicSettings, listAddresses } from "@/lib/customer";
import { createClient } from "@/lib/supabase/server";
import { todayIn } from "@/lib/utils";
import { BookingWizard } from "@/components/booking/booking-wizard";
import type { SlotRow } from "@/lib/actions/bookings";

export const metadata = { title: "What needs repair?" };

export default async function BookPage({
  searchParams,
}: {
  searchParams: { service?: string; issue?: string; step?: string; address?: string };
}) {
  await requireCustomer();
  const [cats, addresses, settings, visitCharge, slots] = await Promise.all([
    getCatalogue(),
    listAddresses(),
    getPublicSettings(),
    currentVisitCharge(),
    createClient().rpc("booking_slots", { p_from: todayIn(), p_days: 14 }),
  ]);
  if (slots.error) throw new Error(slots.error.message);
  const link = resolveBookLink(cats, searchParams.service, searchParams.issue);
  return (
    <BookingWizard
      categories={cats}
      addresses={addresses.map((a) => ({ id: a.id, label: a.label, summary: addressSummary(a), served: a.served, isDefault: a.is_default, contactName: a.contact_name, contactPhone: a.contact_phone }))}
      slots={(slots.data ?? []) as SlotRow[]}
      initialCategory={link.categoryId ?? undefined}
      initialIssue={link.issueId ?? undefined}
      visitCharge={visitCharge}
      resumeStep={searchParams.step}
      resumeAddressId={searchParams.address}
      emergency={{ enabled: settings.emergencyEnabled, phone: settings.supportPhone }}
    />
  );
}
