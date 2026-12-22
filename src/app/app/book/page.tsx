import { requireCustomer } from "@/lib/auth/context";
import { resolveBookLink, resolveRepeat } from "@/lib/book-link";
import { uuidSchema } from "@/lib/validation/common";
import { getCatalogue } from "@/lib/catalogue";
import { currentVisitCharge } from "@/lib/visit-fee";
import { addressSummary, getPublicSettings, listAddresses } from "@/lib/customer";
import { createClient } from "@/lib/supabase/server";
import { todayIn } from "@/lib/utils";
import { BookingWizard } from "@/components/booking/booking-wizard";
import type { SlotRow } from "@/lib/actions/bookings";

export const metadata = { title: "What needs repair?" };

export default async function BookPage(props: { searchParams: Promise<{ service?: string; issue?: string; step?: string; address?: string; again?: string }> }) {
  const searchParams = await props.searchParams;
  const ctx = await requireCustomer();
  const again = uuidSchema.safeParse(searchParams.again);
  const [cats, addresses, settings, visitCharge, slots, past] = await Promise.all([
    getCatalogue(),
    listAddresses(),
    getPublicSettings(),
    currentVisitCharge(),
    (await createClient()).rpc("booking_slots", { p_from: todayIn(), p_days: 14 }),
    again.success
      ? (await createClient()).from("bookings").select("category_id, subcategory_id, address_id, description").eq("id", again.data).eq("customer_id", ctx.userId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (slots.error) throw new Error(slots.error.message);
  const link = resolveBookLink(cats, searchParams.service, searchParams.issue);
  const repeat = past.data
    ? resolveRepeat(cats, addresses, { categoryId: past.data.category_id, issueId: past.data.subcategory_id, addressId: past.data.address_id, description: past.data.description })
    : null;
  return (
    <BookingWizard
      categories={cats}
      addresses={addresses.map((a) => ({ id: a.id, label: a.label, summary: addressSummary(a), served: a.served, isDefault: a.is_default, contactName: a.contact_name, contactPhone: a.contact_phone }))}
      slots={(slots.data ?? []) as SlotRow[]}
      initialCategory={link.categoryId ?? undefined}
      initialIssue={link.issueId ?? undefined}
      visitCharge={visitCharge}
      repeat={repeat ?? undefined}
      resumeStep={searchParams.step}
      resumeAddressId={searchParams.address}
      emergency={{ enabled: settings.emergencyEnabled, phone: settings.supportPhone }}
    />
  );
}
