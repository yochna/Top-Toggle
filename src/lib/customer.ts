import "server-only";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/booking-detail";
import type { BookingPriority, BookingStatus, Progress, VisitPaymentStatus } from "@/lib/bookings";

export type AddressRow = {
  id: string; label: string; contact_name: string; contact_phone: string; flat_no: string | null; building: string | null; society_id: string | null; society: string | null; line1: string; line2: string | null; landmark: string | null;
  area: string; city: string; state: string | null; pincode: string; lat: number | null; lng: number | null;
  location_source: "gps" | "map" | "none"; is_default: boolean; served: boolean;
};

export async function listAddresses(): Promise<AddressRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("addresses")
    .select("id, label, contact_name, contact_phone, flat_no, building, society_id, society(name), line1, line2, landmark, area, city, state, pincode, lat, lng, location_source, is_default")
    .is("deleted_at", null)
    .order("is_default", { ascending: false })
    .order("created_at");
  if (error) throw new Error(error.message);
  const pins = Array.from(new Set((data ?? []).map((a) => a.pincode)));
  const { data: areas } = pins.length ? await supabase.from("service_areas").select("pincode").in("pincode", pins).eq("is_active", true) : { data: [] };
  const served = new Set((areas ?? []).map((a) => a.pincode));
  return (data ?? []).map(({ society, ...a }) => ({ ...a, society: one(society as unknown as { name: string } | null)?.name ?? null, lat: a.lat === null ? null : Number(a.lat), lng: a.lng === null ? null : Number(a.lng), served: served.has(a.pincode) }));
}

export function addressSummary(a: Pick<AddressRow, "line1" | "area" | "city" | "pincode">) {
  return `${a.line1}, ${a.area}, ${a.city} ${a.pincode}`;
}

export type JobRow = Progress & {
  id: string; reference: string; status: BookingStatus; priority: BookingPriority; flow: number;
  preferred_start: string; preferred_end: string; created_at: string; closed_at: string | null;
  category: { name: string; icon: string }; subcategory: string | null; address: string; area: string; pro: string | null;
  visit_payment_status: VisitPaymentStatus; visit_fee: number; payable: number | null; paid: number | null; refunded: number | null;
  rating: number | null; comment: string | null;
};

export const JOB_FILTERS = ["all", "active", "completed", "cancelled"] as const;
export type JobFilter = (typeof JOB_FILTERS)[number];

/** One page of the signed-in customer's own bookings. The database works out whose they are. */
export async function listMyJobs(filter: JobFilter = "all", limit = 10, offset = 0): Promise<{ rows: JobRow[]; total: number }> {
  const { data, error } = await (await createClient()).rpc("my_bookings", { p_filter: filter, p_limit: limit, p_offset: offset });
  if (error) throw new Error(error.message);
  return data as { rows: JobRow[]; total: number };
}

export async function getPublicSettings() {
  const { data } = await (await createClient()).from("app_settings").select("business_name, support_phone, support_email, emergency_enabled, timezone, work_start, work_end").maybeSingle();
  return {
    businessName: data?.business_name ?? "Tap & Toggle",
    supportPhone: data?.support_phone ?? null,
    supportEmail: data?.support_email ?? null,
    emergencyEnabled: data?.emergency_enabled ?? false,
    timezone: data?.timezone ?? "Asia/Kolkata",
    hours: data ? { from: data.work_start as string, to: data.work_end as string } : null,
  };
}
