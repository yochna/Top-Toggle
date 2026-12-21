import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/misc";
import { SubcategoryList } from "@/components/admin/services";
import { uuidSchema } from "@/lib/validation/common";

export const metadata = { title: "Service" };

export default async function ServicePage({ params }: { params: { id: string } }) {
  const { membership } = await requirePermission("admin", "services.manage");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const supabase = createClient();
  const [{ data: cat }, { data: subs }] = await Promise.all([
    supabase.from("service_categories").select("id, name, description").eq("id", params.id).eq("society_id", membership.society_id).maybeSingle(),
    supabase.from("service_subcategories").select("id, name, description, is_active, is_other").eq("category_id", params.id).is("deleted_at", null).order("is_other").order("display_order").order("name"),
  ]);
  if (!cat) notFound();
  return (
    <>
      <Link href="/admin/services" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" />Services</Link>
      <PageHeader title={cat.name} description="Issue types residents choose from. Turn off any you don't handle; “Other” is always available." />
      <SubcategoryList categoryId={cat.id} subs={(subs ?? []).map((s) => ({ id: s.id, name: s.name, description: s.description, isActive: s.is_active, isOther: s.is_other }))} />
    </>
  );
}
