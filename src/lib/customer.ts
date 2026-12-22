import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getContext } from "@/lib/auth/context";
import { one } from "@/lib/booking-detail";
import type { BookingPriority, BookingStatus } from "@/lib/bookings";

export type AddressRow = {
  id: string; label: string; contact_name: string; contact_phone: string; line1: string; line2: string | null; landmark: string | null;
  area: string; city: string; state: string | null; pincode: string; lat: number | null; lng: number | null;
  location_source: "gps" | "map" | "none"; is_default: boolean; served: boolean;
};

export async function listAddresses(): Promise<AddressRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("addresses")
    .select("id, label, contact_name, contact_phone, line1, line2, landmark, area, city, state, pincode, lat, lng, location_source, is_default")
    .is("deleted_at", null)
    .order("is_default", { ascending: false })
    .order("created_at");
  if (error) throw new Error(error.message);
  const pins = Array.from(new Set((data ?? []).map((a) => a.pincode)));
  const { data: areas } = pins.length ? await supabase.from("service_areas").select("pincode").in("pincode", pins).eq("is_active", true) : { data: [] };
  const served = new Set((areas ?? []).map((a) => a.pincode));
  return (data ?? []).map((a) => ({ ...a, lat: a.lat === null ? null : Number(a.lat), lng: a.lng === null ? null : Number(a.lng), served: served.has(a.pincode) }));
}

export function addressSummary(a: Pick<AddressRow, "line1" | "area" | "city" | "pincode">) {
  return `${a.line1}, ${a.area}, ${a.city} ${a.pincode}`;
}

export type JobRow = {
  id: string; reference: string; status: BookingStatus; priority: BookingPriority; description: string;
  preferred_start: string; preferred_end: string; created_at: string;
  category: { name: string; icon: string }; subcategory: string | null; area: string;
};

export async function listMyJobs(opts: { active?: boolean; limit?: number } = {}): Promise<JobRow[]> {
  const ctx = await getContext();
  if (!ctx) return [];
  let q = (await createClient())
    .from("bookings")
    .select("id, reference, status, priority, description, preferred_start, preferred_end, created_at, address, service_categories(name, icon), service_subcategories(name)")
    .eq("customer_id", ctx.userId)
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 100);
  if (opts.active !== undefined) q = opts.active ? q.not("status", "in", "(closed,cancelled)") : q.in("status", ["closed", "cancelled"]);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map((b) => ({
    id: b.id, reference: b.reference, status: b.status, priority: b.priority, description: b.description,
    preferred_start: b.preferred_start, preferred_end: b.preferred_end, created_at: b.created_at,
    category: one(b.service_categories as unknown as { name: string; icon: string })!,
    subcategory: one(b.service_subcategories as unknown as { name: string } | null)?.name ?? null,
    area: [(b.address as { area?: string })?.area, (b.address as { city?: string })?.city].filter(Boolean).join(", "),
  }));
}

export async function getPublicSettings() {
  const { data } = await (await createClient()).from("app_settings").select("business_name, support_phone, support_email, emergency_enabled, timezone").maybeSingle();
  return {
    businessName: data?.business_name ?? "Tap & Toggle",
    supportPhone: data?.support_phone ?? null,
    supportEmail: data?.support_email ?? null,
    emergencyEnabled: data?.emergency_enabled ?? false,
    timezone: data?.timezone ?? "Asia/Kolkata",
  };
}
