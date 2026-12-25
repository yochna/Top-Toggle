import { logPrivateView } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/context";
import { listCustomers } from "@/lib/admin";
import { fmtDate } from "@/lib/bookings";
import { PageHeader } from "@/components/ui/misc";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Customers" };

export default async function AdminCustomers(props: { searchParams: Promise<{ q?: string }> }) {
  const searchParams = await props.searchParams;
  await requireStaff("customers.view");
  const q = (searchParams.q ?? "").slice(0, 80);
  await logPrivateView("customers");
  const rows = await listCustomers(q || undefined);
  return (
    <div className="space-y-5">
      <PageHeader title="Customers" description="Anyone who has saved an address or posted a job. Up to 500 most recent sign-ups are searched." />
      <form className="flex max-w-md gap-2" action="/admin/customers">
        <Input name="q" defaultValue={q} placeholder="Name, email or phone" aria-label="Search customers" />
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <div tabIndex={0} role="region" aria-label="Customers" className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr><th className="px-4 py-2.5 font-medium">Name</th><th className="px-4 py-2.5 font-medium">Contact</th><th className="px-4 py-2.5 font-medium">Addresses</th><th className="px-4 py-2.5 font-medium">Jobs</th><th className="px-4 py-2.5 font-medium">Joined</th></tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-2.5 font-medium">{c.full_name ?? "—"}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{[c.phone, c.email].filter(Boolean).join(", ")}</td>
                <td className="px-4 py-2.5 tabular-nums">{c.addresses}</td>
                <td className="px-4 py-2.5 tabular-nums">{c.jobs}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{fmtDate(c.created_at)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">No customers found.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
