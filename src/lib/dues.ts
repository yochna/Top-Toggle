import "server-only";
import { createClient } from "@/lib/supabase/server";

// The code can go live before its migration (20261231000700). Until then these
// functions don't exist and the feature stays off instead of breaking pages.
const notInstalled = (e: { code?: string } | null) => e?.code === "PGRST202";

export type Payee = { kind: "visit" | "work"; amount: number; upi_id: string | null; name: string; reference: string };

/** Who the customer pays by UPI right now, and how much. Null when nothing is due to the Pro. */
export async function getPayee(bookingId: string): Promise<Payee | null> {
  const { data, error } = await (await createClient()).rpc("booking_payee", { p_booking_id: bookingId });
  if (notInstalled(error)) return null;
  if (error) throw new Error(error.message);
  return data ? { ...(data as Payee), amount: Number((data as Payee).amount) } : null;
}

export type DuePayment = { id: string; amount: number; method: "upi" | "cash"; reference: string | null; status: "submitted" | "received" | "rejected"; /** Missing until migration 20261231000800. */ kind?: "payment" | "refund"; created_at: string };
export type MyDues = { to_pay: number; checking: number; blocked: boolean; rejected: boolean; /** Paid ahead and not used yet. */ balance: number; /** Visits the balance pays for. */ covers: number; /** What paying ahead costs; 0 when it isn't offered. */ advance: number; upi_id: string | null; name: string; payments: DuePayment[] };

/** What the signed-in Pro owes the platform. */
export async function getMyDues(): Promise<MyDues> {
  const { data, error } = await (await createClient()).rpc("my_platform_dues");
  if (notInstalled(error)) return { to_pay: 0, checking: 0, blocked: false, rejected: false, balance: 0, covers: 0, advance: 0, upi_id: null, name: "", payments: [] };
  if (error) throw new Error(error.message);
  const d = data as MyDues | null;
  if (!d) throw new Error("No Pro profile.");
  return { ...d, to_pay: Number(d.to_pay), checking: Number(d.checking), balance: Number(d.balance ?? 0), covers: Number(d.covers ?? 0), advance: Number(d.advance ?? 0) };
}

export type ProDue = { id: string; name: string; phone: string; status: string; owed: number; received: number; checking: number; /** Paid ahead and unused. Missing until migration 20261231000800. */ balance?: number; advance?: number; last_visit_at: string | null };

/** Staff: every Pro with dues or payments, most owed first. Null until the migration is applied. */
export async function getPlatformDues(proId?: string): Promise<ProDue[] | null> {
  const { data, error } = await (await createClient()).rpc("platform_dues", { p_pro_id: proId ?? null });
  if (notInstalled(error)) return null;
  if (error) throw new Error(error.message);
  return data as ProDue[];
}
