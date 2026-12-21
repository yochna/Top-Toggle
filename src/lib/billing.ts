import "server-only";
import { createClient } from "@/lib/supabase/server";

export type EstimateLine = { id: string; kind: string; description: string; quantity: number; unit_price: number; line_total: number };
export type Estimate = {
  id: string; version: number; status: "pending" | "approved" | "rejected" | "superseded"; description: string;
  total_amount: number; created_at: string; decided_at: string | null; items: EstimateLine[];
  decision_note: string | null;
};

/** Estimates for a booking, newest first (RLS: anyone who can see the booking). */
export async function getEstimates(bookingId: string): Promise<Estimate[]> {
  const { data, error } = await createClient()
    .from("booking_estimates")
    .select("id, version, status, description, total_amount, created_at, decided_at, estimate_items(id, kind, description, quantity, unit_price, line_total), estimate_approvals(note, created_at)")
    .eq("booking_id", bookingId)
    .order("version", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((e) => {
    const approvals = (e.estimate_approvals ?? []) as { note: string | null; created_at: string }[];
    return {
      id: e.id, version: e.version, status: e.status, description: e.description,
      total_amount: Number(e.total_amount), created_at: e.created_at, decided_at: e.decided_at,
      items: ((e.estimate_items ?? []) as EstimateLine[]).map((i) => ({ ...i, quantity: Number(i.quantity), unit_price: Number(i.unit_price), line_total: Number(i.line_total) })),
      decision_note: approvals.sort((x, y) => y.created_at.localeCompare(x.created_at))[0]?.note ?? null,
    };
  });
}

export type Ledger = {
  id: string; payable: number; paid: number; refunded: number; status: string; overridden: boolean; notes: string | null;
  transactions: { id: string; amount: number; method: string; status: string; reference: string | null; paid_at: string; notes: string | null; receipt: { id: string; number: string } | null }[];
  refunds: { id: string; amount: number; reason: string; reference: string | null; processed_at: string | null }[];
};

/** Payment ledger for a booking, or null if none yet / not visible (not your job). */
export async function getLedger(bookingId: string): Promise<Ledger | null> {
  const { data } = await createClient()
    .from("payments")
    .select("id, amount_payable, amount_paid, amount_refunded, status, payable_overridden, notes, payment_transactions(id, amount, method, status, reference, paid_at, notes, payment_receipts(id, receipt_number)), refunds(id, amount, reason, reference, processed_at)")
    .eq("booking_id", bookingId)
    .maybeSingle();
  if (!data) return null;
  type Tx = { id: string; amount: number; method: string; status: string; reference: string | null; paid_at: string; notes: string | null; payment_receipts: { id: string; receipt_number: string }[] | { id: string; receipt_number: string } | null };
  return {
    id: data.id,
    payable: Number(data.amount_payable),
    paid: Number(data.amount_paid),
    refunded: Number(data.amount_refunded),
    status: data.status,
    overridden: data.payable_overridden,
    notes: data.notes,
    transactions: ((data.payment_transactions ?? []) as Tx[])
      .map((t) => {
        const r = Array.isArray(t.payment_receipts) ? t.payment_receipts[0] : t.payment_receipts;
        return { id: t.id, amount: Number(t.amount), method: t.method, status: t.status, reference: t.reference, paid_at: t.paid_at, notes: t.notes, receipt: r ? { id: r.id, number: r.receipt_number } : null };
      })
      .sort((x, y) => y.paid_at.localeCompare(x.paid_at)),
    refunds: ((data.refunds ?? []) as Ledger["refunds"]).map((r) => ({ ...r, amount: Number(r.amount) })),
  };
}

export async function getReview(bookingId: string) {
  const { data } = await createClient().from("reviews").select("rating, comment, created_at").eq("booking_id", bookingId).maybeSingle();
  return data;
}
