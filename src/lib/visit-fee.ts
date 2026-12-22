import "server-only";
import { unstable_cache } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createPublicClient } from "@/lib/supabase/public";

export type VisitFeeStatus = "not_due" | "claimed" | "confirmed" | "disputed" | "waived" | "refunded";
export type VisitFee = {
  amount: number; status: VisitFeeStatus; arrived_at: string | null; confirmed_at: string | null; dispute_reason: string | null; resolution_note: string | null;
  can_confirm: boolean; can_dispute: boolean; can_enter_code: boolean;
  /** Present only for the Pro on the job. */
  my_earning?: number;
};

/** What the caller may know about a job's visit charge; null when the job has none. */
export async function getVisitFee(bookingId: string): Promise<VisitFee | null> {
  const { data, error } = await (await createClient()).rpc("booking_visit_fee", { p_booking_id: bookingId });
  if (error) throw new Error(error.message);
  return (data as VisitFee | null) ?? null;
}

/** The code the customer reads out at the door. Null unless the caller is the customer on a live visit. */
export async function getArrivalCode(bookingId: string): Promise<string | null> {
  const { data, error } = await (await createClient()).rpc("my_arrival_code", { p_booking_id: bookingId });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

/** Visit charge for new bookings, straight from the database: the booking form must show the current amount. */
export async function currentVisitCharge(): Promise<number> {
  const { data, error } = await (await createClient()).rpc("visit_charge");
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/** Cached copy for public pages. */
export const publicVisitCharge = unstable_cache(
  async (): Promise<number> => {
    const { data, error } = await createPublicClient().rpc("visit_charge");
    if (error) throw new Error(`Could not load the visit charge: ${error.message}`);
    return Number(data ?? 0);
  },
  ["public-visit-charge"],
  { revalidate: 300, tags: ["catalogue"] },
);
