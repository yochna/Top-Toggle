import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { listAddresses } from "@/lib/customer";
import { safeNext } from "@/lib/validation/common";
import { AddressForm } from "@/components/address/address-form";

export const metadata = { title: "Edit address" };

export default async function EditAddressPage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ next?: string }> }) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  await requireCustomer();
  const a = (await listAddresses()).find((x) => x.id === params.id);
  if (!a) notFound();
  const next = searchParams.next ? safeNext(searchParams.next, "/app/addresses") : undefined;
  return (
    <div className="space-y-5">
      <Link href={next ?? "/app/addresses"} className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />{next ? "Back" : "Addresses"}</Link>
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Edit address</h1>
      <p className="text-sm text-muted-foreground">Bookings you&apos;ve already made keep the address they were made with.</p>
      {!a.flat_no && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">We now ask for the flat number and building separately. Your saved line was: <span className="font-medium">{a.line1}</span></p>}
      <AddressForm
        next={next}
        initial={{
          id: a.id, label: a.label, contactName: a.contact_name, contactPhone: a.contact_phone, flatNo: a.flat_no ?? "", building: a.building ?? "", societyId: a.society_id ?? "", line2: a.line2 ?? "",
          landmark: a.landmark ?? "", area: a.area, city: a.city, state: a.state ?? "", pincode: a.pincode, lat: a.lat, lng: a.lng,
          source: a.location_source, makeDefault: a.is_default,
        }}
      />
    </div>
  );
}
