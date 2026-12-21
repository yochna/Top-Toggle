import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { AddressForm } from "@/components/address/address-form";
import { safeNext } from "@/lib/validation/common";

export const metadata = { title: "Add address" };

export default async function NewAddressPage({ searchParams }: { searchParams: { next?: string } }) {
  const ctx = await requireCustomer();
  const next = safeNext(searchParams.next, "/app/addresses");
  return (
    <div className="space-y-5">
      <Link href={next} className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />Back</Link>
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Add an address</h1>
      <AddressForm
        next={next}
        initial={{
          id: null, label: "Home", contactName: ctx.profile?.full_name ?? "", contactPhone: ctx.phone ?? ctx.profile?.phone ?? "",
          line1: "", line2: "", landmark: "", area: "", city: "", state: "", pincode: "", lat: null, lng: null, source: "none",
          makeDefault: ctx.addresses === 0,
        }}
      />
    </div>
  );
}
