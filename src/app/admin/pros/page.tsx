import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { listPros } from "@/lib/admin";
import { PageHeader } from "@/components/ui/misc";
import { ProsTable } from "@/components/admin/pros";
import { cn } from "@/lib/utils";

export const metadata = { title: "Pros" };
const FILTERS = [["pending", "Pending"], ["approved", "Verified"], ["rejected", "Rejected"], ["suspended", "Suspended"], ["deactivated", "Deactivated"], ["draft", "Not submitted"], ["all", "All"]] as const;

export default async function AdminPros(props: { searchParams: Promise<{ status?: string }> }) {
  const searchParams = await props.searchParams;
  await requireStaff("pros.view");
  const status = FILTERS.some(([k]) => k === searchParams.status) ? searchParams.status! : "pending";
  const rows = await listPros(status);
  return (
    <div className="space-y-5">
      <PageHeader title="Pros" description="Check each new Pro's photo ID and details before they can take jobs. Suspend or deactivate an account at any time." />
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
