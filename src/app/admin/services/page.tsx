import { requireStaff } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { priceLine } from "@/lib/bookings";
import { PageHeader } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { AddIssue, CategoryDialog, CategoryIcon, IssueRow, PriceDialog } from "@/components/admin/catalogue";
import type { PricingType } from "@/lib/validation/services";

export const metadata = { title: "Services & pricing" };

export default async function AdminServices() {
  const ctx = await requireStaff();
  const canServices = ctx.can("services.manage");
  const canPricing = ctx.can("pricing.manage");
  if (!canServices && !canPricing) return <p className="text-sm text-muted-foreground">Your role can&apos;t manage services.</p>;
  const s = await createClient();
  const [cats, subs, prices] = await Promise.all([
    s.from("service_categories").select("*").order("display_order").order("name"),
    s.from("service_subcategories").select("id, category_id, name, is_other, is_active, display_order").order("is_other").order("display_order").order("name"),
    s.from("service_pricing").select("category_id, subcategory_id, pricing_type, amount, notes").eq("is_active", true),
  ]);
  for (const r of [cats, subs, prices]) if (r.error) throw new Error(r.error.message);
  const priceOf = (catId: string, subId: string | null) =>
    (prices.data ?? []).find((p) => p.category_id === catId && (subId ? p.subcategory_id === subId : !p.subcategory_id)) ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Services & pricing"
        description="What customers can book, the issue types they pick from, and the price shown before they post. A price on an issue type overrides the service price."
        actions={canServices ? <CategoryDialog /> : undefined}
      />
      <div className="space-y-4">
        {(cats.data ?? []).map((c) => {
          const base = priceOf(c.id, null);
          const mine = (subs.data ?? []).filter((x) => x.category_id === c.id);
          return (
            <section key={c.id} className="rounded-xl border bg-card">
              <header className="flex flex-wrap items-center gap-3 border-b p-4">
                <CategoryIcon name={c.icon} />
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{c.name} {!c.is_active && <Badge tone="neutral">Hidden</Badge>} {c.allow_emergency && <Badge tone="red">Emergency</Badge>}</h2>
                  <p className="text-sm text-muted-foreground">{base ? priceLine({ pricing_type: base.pricing_type, base_amount: base.amount }) : <span className="text-amber-700">No price set: jobs are posted as &ldquo;Quote after visit&rdquo;</span>} · about {c.estimated_duration_minutes} min</p>
                </div>
                {canPricing && <PriceDialog categoryId={c.id} label={c.name} current={base ? { pricingType: base.pricing_type as PricingType, amount: Number(base.amount), notes: base.notes } : null} />}
                {canServices && <CategoryDialog initial={{ id: c.id, name: c.name, description: c.description ?? "", icon: c.icon, displayOrder: c.display_order, estimatedDurationMinutes: c.estimated_duration_minutes, allowEmergency: c.allow_emergency, isActive: c.is_active }} />}
              </header>
              <ul className="divide-y">
                {mine.map((x) => {
                  const p = priceOf(c.id, x.id);
                  return (
                    <li key={x.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
                      <span className={`flex-1 ${x.is_active ? "" : "text-muted-foreground line-through"}`}>{x.name}{x.is_other && <span className="text-muted-foreground"> (catch-all)</span>}</span>
                      <span className="text-muted-foreground">{p ? priceLine({ pricing_type: p.pricing_type, base_amount: p.amount }) : "Service price"}</span>
                      {canPricing && <PriceDialog categoryId={c.id} subcategoryId={x.id} label={`${c.name} · ${x.name}`} current={p ? { pricingType: p.pricing_type as PricingType, amount: Number(p.amount), notes: p.notes } : null} />}
                      {canServices && <IssueRow categoryId={c.id} sub={{ id: x.id, name: x.name, isOther: x.is_other, isActive: x.is_active }} />}
                    </li>
                  );
                })}
              </ul>
              {canServices && <div className="border-t p-3"><AddIssue categoryId={c.id} /></div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
