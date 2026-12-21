import { Store } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { VendorDialog, VendorsTable, type VendorRow } from "@/components/admin/vendors";

export const metadata = { title: "Vendors" };

export default async function VendorsPage() {
  const session = await requirePermission("admin", "vendors.manage");
  const sid = session.membership.society_id;
  const supabase = createClient();
  const [{ data: vendors, error }, { data: techs }] = await Promise.all([
    supabase.from("vendors").select("id, name, contact_person, phone, email, gstin, notes, is_active").eq("society_id", sid).is("deleted_at", null).order("name"),
    supabase.from("technicians").select("vendor_id").eq("society_id", sid).eq("is_active", true).not("vendor_id", "is", null),
  ]);
  if (error) throw new Error(error.message);
  const rows: VendorRow[] = (vendors ?? []).map((v) => ({
    id: v.id,
    name: v.name,
    contactPerson: v.contact_person,
    phone: v.phone,
    email: v.email,
    gstin: v.gstin,
    notes: v.notes,
    isActive: v.is_active,
    technicians: (techs ?? []).filter((t) => t.vendor_id === v.id).length,
  }));
  return (
    <>
      <PageHeader title="Vendors" description="Outside agencies whose technicians work in your society." actions={<VendorDialog />} />
      {rows.length ? <VendorsTable rows={rows} /> : <EmptyState icon={<Store />} title="No vendors yet" description="Add an agency, then add its technicians under Technicians." action={<VendorDialog />} />}
    </>
  );
}
