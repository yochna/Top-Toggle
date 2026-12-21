import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/misc";
import { PricingList, type Price, type PricingCategory } from "@/components/admin/pricing";
import type { PricingType } from "@/lib/validation/services";

export const metadata = { title: "Pricing" };

export default async function PricingPage() {
  const { membership } = await requirePermission("admin", "pricing.manage");
  const sid = membership.society_id;
  const supabase = createClient();
  const [{ data: cats, error }, { data: subs }, { data: rules }] = await Promise.all([
    supabase.from("service_categories").select("id, name, icon, is_active").eq("society_id", sid).is("deleted_at", null).order("display_order"),
    supabase.from("service_subcategories").select("id, category_id, name").eq("society_id", sid).eq("is_active", true).is("deleted_at", null).order("is_other").order("display_order"),
    supabase.from("service_pricing").select("category_id, subcategory_id, pricing_type, amount, unit_label, notes").eq("society_id", sid).eq("is_active", true),
  ]);
  if (error) throw new Error(error.message);
  const toPrice = (r: { pricing_type: string; amount: number | string; unit_label: string | null; notes: string | null }): Price => ({
    pricingType: r.pricing_type as PricingType,
    amount: Number(r.amount),
    unitLabel: r.unit_label,
    notes: r.notes,
  });
  const byCat = new Map((rules ?? []).filter((r) => r.category_id).map((r) => [r.category_id as string, toPrice(r)]));
  const bySub = new Map((rules ?? []).filter((r) => r.subcategory_id).map((r) => [r.subcategory_id as string, toPrice(r)]));
  const rows: PricingCategory[] = (cats ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    icon: c.icon,
    isActive: c.is_active,
    price: byCat.get(c.id) ?? null,
    subs: (subs ?? []).filter((s) => s.category_id === c.id).map((s) => ({ id: s.id, name: s.name, price: bySub.get(s.id) ?? null })),
  }));
  return (
    <>
      <PageHeader title="Pricing" description="What residents see before booking. Set a price per service, and override it for specific issue types where needed." />
      <PricingList categories={rows} />
    </>
  );
}
