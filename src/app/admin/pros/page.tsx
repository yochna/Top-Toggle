import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { listPros } from "@/lib/admin";
import { PageHeader } from "@/components/ui/misc";
import { ProsTable } from "@/components/admin/pros";
import { cn } from "@/lib/utils";

export const metadata = { title: "Pros" };
const FILTERS = [["approved", "Live"], ["suspended", "Suspended"], ["pending", "Legacy pending"], ["rejected", "Returned"], ["draft", "Not live"], ["all", "All"]] as const;

export default async function AdminPros({ searchParams }: { searchParams: { status?: string } }) {
  await requireStaff("pros.view");
  const status = FILTERS.some(([k]) => k === searchParams.status) ? searchParams.status! : "approved";
  const rows = await listPros(status);
  return (
    <div className="space-y-5">
      <PageHeader title="Pros" description="Pros sign up themselves with basic details and payout information, and go live immediately. Suspend any account that needs to be stopped." />
      <nav className="flex flex-wrap gap-1.5" aria-label="Filter">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={`/admin/pros?status=${k}`} aria-current={status === k ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 text-sm", status === k ? "border-primary bg-secondary font-medium" : "bg-card hover:border-primary/40")}>{label}</Link>
        ))}
      </nav>
      <ProsTable rows={rows} />
    </div>
  );
}
