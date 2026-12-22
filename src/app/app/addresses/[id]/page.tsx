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
      <p className="text-sm text-muted-foreground">Jobs you&apos;ve already posted keep the address they were posted with.</p>
      <AddressForm
        next={next}
        initial={{
          id: a.id, label: a.label, contactName: a.contact_name, contactPhone: a.contact_phone, line1: a.line1, line2: a.line2 ?? "",
          landmark: a.landmark ?? "", area: a.area, city: a.city, state: a.state ?? "", pincode: a.pincode, lat: a.lat, lng: a.lng,
          source: a.location_source, makeDefault: a.is_default,
        }}
      />
    </div>
  );
}
