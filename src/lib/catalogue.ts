import "server-only";
import { unstable_cache } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";
import { priceLine } from "@/lib/bookings";

export type CatalogueSub = { id: string; name: string; isOther: boolean; price: string | null };
export type CatalogueCategory = {
  id: string;
  slug: string;
  name: string;
  icon: string;
  description: string | null;
  durationMinutes: number;
  allowEmergency: boolean;
  price: string | null;
  subs: CatalogueSub[];
};

/** Active services with display prices. Readable by anyone (RLS: is_active). */
export const getCatalogue = unstable_cache(
  async (): Promise<CatalogueCategory[]> => {
    const supabase = createPublicClient();
    const [{ data: cats, error }, { data: subs, error: e2 }, { data: prices, error: e3 }] = await Promise.all([
      supabase.from("service_categories").select("id, slug, name, icon, description, estimated_duration_minutes, allow_emergency").eq("is_active", true).order("display_order"),
      supabase.from("service_subcategories").select("id, category_id, name, is_other").eq("is_active", true).order("is_other").order("display_order"),
      supabase.from("service_pricing").select("category_id, subcategory_id, pricing_type, amount").eq("is_active", true),
    ]);
    const err = error ?? e2 ?? e3;
    if (err) throw new Error(`Could not load services: ${err.message}`);
    const priceFor = (catId: string, subId: string | null) => {
      const p = (prices ?? []).find((x) => (subId ? x.subcategory_id === subId : x.category_id === catId && !x.subcategory_id));
      return p ? priceLine({ pricing_type: p.pricing_type, base_amount: p.amount }) : null;
    };
    return (cats ?? []).map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      icon: c.icon,
      description: c.description,
      durationMinutes: c.estimated_duration_minutes,
      allowEmergency: c.allow_emergency,
      price: priceFor(c.id, null),
      subs: (subs ?? [])
        .filter((s) => s.category_id === c.id)
        // A custom request never has a list price; the Pro sends an estimate.
        .map((s) => ({ id: s.id, name: s.name, isOther: s.is_other, price: s.is_other ? "Quote after visit" : priceFor(c.id, s.id) })),
    }));
  },
  ["public-catalogue-v3"],
  { revalidate: 300, tags: ["catalogue"] },
);

export type ServedArea = { area: string; city: string };

/** Active service area names (public; pincodes are not exposed). */
export const getServedAreas = unstable_cache(
  async (): Promise<ServedArea[]> => {
    const { data, error } = await createPublicClient().rpc("served_areas");
    if (error) throw new Error(`Could not load service areas: ${error.message}`);
    return ((data ?? []) as { area_name: string; city: string }[]).map((a) => ({ area: a.area_name, city: a.city }));
  },
  ["public-served-areas-v2"],
  { revalidate: 300, tags: ["service-areas"] },
);
