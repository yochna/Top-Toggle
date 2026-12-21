import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/misc";
import { CategoryDialog, CategoryList, type CategoryRow } from "@/components/admin/services";

export const metadata = { title: "Services" };

export default async function ServicesPage() {
  const { membership } = await requirePermission("admin", "services.manage");
  const sid = membership.society_id;
  const supabase = createClient();
  const [{ data: cats, error }, { data: subs }] = await Promise.all([
    supabase.from("service_categories").select("*").eq("society_id", sid).is("deleted_at", null).order("display_order").order("name"),
    supabase.from("service_subcategories").select("category_id").eq("society_id", sid).eq("is_active", true).is("deleted_at", null),
  ]);
  if (error) throw new Error(error.message);
  const rows: CategoryRow[] = (cats ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    icon: c.icon,
    estimatedDurationMinutes: c.estimated_duration_minutes,
    allowUrgent: c.allow_urgent,
    allowEmergency: c.allow_emergency,
    requiresPhoto: c.requires_photo,
    residentVisible: c.resident_visible,
    isActive: c.is_active,
    subcategories: (subs ?? []).filter((s) => s.category_id === c.id).length,
  }));
  return (
    <>
      <PageHeader title="Services" description="Choose which services your society offers, in what order, and the issue types residents pick from." actions={<CategoryDialog />} />
      <CategoryList categories={rows} />
    </>
  );
}
