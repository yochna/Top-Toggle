import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { listAddresses } from "@/lib/customer";
import { AddressForm } from "@/components/address/address-form";
import { safeNext } from "@/lib/validation/common";

export const metadata = { title: "Add address" };

export default async function NewAddressPage(props: { searchParams: Promise<{ next?: string }> }) {
  const searchParams = await props.searchParams;
  const ctx = await requireCustomer();
  const next = safeNext(searchParams.next, "/app/addresses");
  // Everything here comes from the signed-in account: a verified phone first,
  // otherwise whatever this customer last used for an address of their own.
  const last = (await listAddresses())[0];
  const phone = ctx.profile?.phone_verified ? ctx.profile.phone : null;
  return (
    <div className="space-y-5">
      <Link href={next} className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />Back</Link>
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Add an address</h1>
      <AddressForm
        next={next}
        initial={{
          id: null, label: "Home", contactName: ctx.profile?.full_name ?? last?.contact_name ?? "", contactPhone: phone ?? last?.contact_phone ?? "",
          flatNo: "", building: "", societyId: "", line2: "", landmark: "", area: "", city: "", state: "", pincode: "", lat: null, lng: null, source: "none",
          makeDefault: ctx.addresses === 0,
        }}
      />
    </div>
  );
}
