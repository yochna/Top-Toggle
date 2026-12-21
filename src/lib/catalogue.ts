import "server-only";
import { createClient } from "@/lib/supabase/server";
import { priceLine } from "@/lib/bookings";
import type { WizardCategory } from "@/components/booking/booking-wizard";

/** Bookable catalogue with display prices, for the booking wizard. */
export async function getBookableCatalogue(societyId: string, includeStaffOnly: boolean): Promise<WizardCategory[]> {
  const supabase = createClient();
  let q = supabase
    .from("service_categories")
    .select("id, name, icon, description, requires_photo, allow_urgent, allow_emergency, resident_visible")
    .eq("society_id", societyId)
    .eq("is_active", true)
    .is("deleted_at", null)
    .order("display_order");
  if (!includeStaffOnly) q = q.eq("resident_visible", true);
  const [{ data: cats, error }, { data: subs }, { data: prices }] = await Promise.all([
    q,
    supabase.from("service_subcategories").select("id, category_id, name, description, is_other").eq("society_id", societyId).eq("is_active", true).is("deleted_at", null).order("is_other").order("display_order"),
    supabase.from("service_pricing").select("category_id, subcategory_id, pricing_type, amount").eq("society_id", societyId).eq("is_active", true),
  ]);
  if (error) throw new Error(error.message);
  const priceOf = (key: "category_id" | "subcategory_id", id: string) => {
    const p = (prices ?? []).find((x) => x[key] === id);
    return p ? priceLine({ pricing_type: p.pricing_type, base_amount: p.amount }) : null;
  };
  return (cats ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    icon: c.icon,
    description: c.description,
    requiresPhoto: c.requires_photo,
    allowUrgent: c.allow_urgent,
    allowEmergency: c.allow_emergency,
    price: priceOf("category_id", c.id),
    subs: (subs ?? []).filter((s) => s.category_id === c.id).map((s) => ({ id: s.id, name: s.name, description: s.description, isOther: s.is_other, price: priceOf("subcategory_id", s.id) })),
  }));
}
