import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { PageHeader } from "@/components/ui/misc";
import { ImportWizard } from "@/components/admin/import-wizard";
import { MAX_IMPORT_ROWS, RESIDENT_IMPORT_COLUMNS } from "@/lib/validation/residents";
import { importResidents } from "../actions";

export const metadata = { title: "Import residents" };

export default async function ImportResidentsPage() {
  await requirePermission("admin", "residents.manage");
  return (
    <>
      <Link href="/admin/residents" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" />Residents</Link>
      <PageHeader title="Import residents" description="Add many residents at once. Towers and flats must already exist — residents are matched by tower name or code and flat number." />
      <ImportWizard
        columns={RESIDENT_IMPORT_COLUMNS}
        sample={[
          ["Tower A", "A-101", "Priya Nair", "priya@example.com", "98765 43210", "Owner", "Yes"],
          ["Tower A", "A-101", "Arjun Nair", "", "98765 43211", "Family", ""],
          ["Tower B", "B-1204", "Neha Kulkarni", "neha@example.com", "", "Tenant", "Yes"],
        ]}
        entity="resident"
        templateName="residents"
        action={importResidents}
        doneHref="/admin/residents"
        maxRows={MAX_IMPORT_ROWS}
      />
    </>
  );
}
