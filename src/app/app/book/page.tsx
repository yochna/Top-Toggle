import { requireCustomer } from "@/lib/auth/context";
import { resolveBookLink, resolveRepeat } from "@/lib/book-link";
import { uuidSchema } from "@/lib/validation/common";
import { getCatalogue } from "@/lib/catalogue";
import { currentVisitCharges } from "@/lib/visit-fee";
import { addressSummary, getPublicSettings, listAddresses } from "@/lib/customer";
import { createClient } from "@/lib/supabase/server";
import { getRatingDue } from "@/lib/booking-detail";
import { todayIn } from "@/lib/utils";
import { BookingWizard } from "@/components/booking/booking-wizard";

export const metadata = { title: "What needs repair?" };

export default async function BookPage(props: { searchParams: Promise<{ service?: string; issue?: string; step?: string; address?: string; again?: string }> }) {
  const searchParams = await props.searchParams;
  const ctx = await requireCustomer();
  const again = uuidSchema.safeParse(searchParams.again);
  const [cats, addresses, settings, charges, ratingDue, past] = await Promise.all([
    getCatalogue(),
    listAddresses(),
    getPublicSettings(),
    currentVisitCharges(),
    getRatingDue(),
    again.success
      ? (await createClient()).from("bookings").select("category_id, subcategory_id, address_id, description").eq("id", again.data).eq("customer_id", ctx.userId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const link = resolveBookLink(cats, searchParams.service, searchParams.issue);
  const repeat = past.data
    ? resolveRepeat(cats, addresses, { categoryId: past.data.category_id, issueId: past.data.subcategory_id, addressId: past.data.address_id, description: past.data.description })
    : null;
  return (
    <BookingWizard
      categories={cats}
      addresses={addresses.map((a) => ({ id: a.id, label: a.label, summary: addressSummary(a), served: a.served, isDefault: a.is_default, contactName: a.contact_name, contactPhone: a.contact_phone, complete: !!a.flat_no && !!a.building, societyId: a.society_id, societyName: a.society }))}
      today={todayIn(settings.timezone)}
      initialCategory={link.categoryId ?? undefined}
      initialIssue={link.issueId ?? undefined}
      charges={charges}
      rateFirst={ratingDue ? `${ratingDue.service}, ${ratingDue.reference}` : undefined}
      repeat={repeat ?? undefined}
      resumeStep={searchParams.step}
      resumeAddressId={searchParams.address}
      urgentEnabled={settings.emergencyEnabled}
    />
  );
}
