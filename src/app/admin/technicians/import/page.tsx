import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { PageHeader } from "@/components/ui/misc";
import { ImportWizard } from "@/components/admin/import-wizard";
import { TECHNICIAN_IMPORT_COLUMNS } from "@/lib/validation/technicians";
import { importTechnicians } from "../actions";

export const metadata = { title: "Import technicians" };

export default async function ImportTechniciansPage() {
  await requirePermission("admin", "technicians.manage");
  return (
    <>
      <Link href="/admin/technicians" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" />Technicians</Link>
      <PageHeader title="Import technicians" description="Skills must match your service categories (e.g. Electrician, Plumber). Separate several skills with commas. Vendors must already exist." />
      <ImportWizard
        columns={TECHNICIAN_IMPORT_COLUMNS}
        sample={[
          ["Suresh Patil", "98000 00001", "", "Electrician", "", "8"],
          ["Imran Shaikh", "98000 00002", "imran@example.com", "Plumber, Carpenter", "", "6"],
        ]}
        entity="technician"
        templateName="technicians"
        action={importTechnicians}
        doneHref="/admin/technicians"
        maxRows={1000}
      />
    </>
  );
}
