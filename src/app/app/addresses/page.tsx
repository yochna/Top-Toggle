import Link from "next/link";
import { MapPin, Plus } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { addressSummary, listAddresses } from "@/lib/customer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/misc";
import { DeleteAddressButton } from "@/components/address/delete-address";

export const metadata = { title: "Addresses" };

export default async function AddressesPage() {
  await requireCustomer();
  const rows = await listAddresses();
  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-3">
        <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Addresses</h1>
        {rows.length < 10 && <Button asChild size="sm"><Link href="/app/addresses/new"><Plus />Add</Link></Button>}
      </div>
      {!rows.length ? (
        <EmptyState icon={<MapPin />} title="No addresses yet" description="Save where Pros should come. You can pin it on a map." action={<Button asChild><Link href="/app/addresses/new">Add an address</Link></Button>} />
      ) : (
        <ul className="space-y-2.5">
          {rows.map((a) => (
            <li key={a.id} className="rounded-2xl border bg-card p-4">
              <div className="flex items-start gap-3">
                <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{a.label}</span>
                    {a.is_default && <Badge tone="green">Default</Badge>}
                    {!a.served && <Badge tone="amber">Not covered yet</Badge>}
                    {a.lat === null && <Badge tone="neutral">No map pin</Badge>}
                  </div>
                  <p className="mt-0.5 text-sm text-muted-foreground">{addressSummary(a)}</p>
                  <p className="text-sm text-muted-foreground">{a.contact_name} · {a.contact_phone}</p>
                </div>
              </div>
              <div className="mt-3 flex gap-2 pl-8">
                <Button asChild size="sm" variant="outline"><Link href={`/app/addresses/${a.id}`}>Edit</Link></Button>
                <DeleteAddressButton id={a.id} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
