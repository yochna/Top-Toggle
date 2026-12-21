import { NextResponse, type NextRequest } from "next/server";
import { addDays, format, parseISO } from "date-fns";
import { getActiveMembership, getContext } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { resolveRange } from "@/lib/report-range";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

const PAGE = 1000;
const MAX_ROWS = 20000;
type Cell = string | number | null | undefined;
const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
const deny = (status: number, error: string) => NextResponse.json({ error }, { status });

/** CSV exports for the reports page. Reads go through RLS with the caller's session. */
export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx) return deny(401, "Sign in required");
  const m = getActiveMembership(ctx);
  if (!m) return deny(403, "No active society");
  const can = (p: string) => m.permissions.includes(p as never);
  const sp = Object.fromEntries(req.nextUrl.searchParams);
  const type = sp.type;
  const need = type === "payments" ? "payments.view" : "reports.view";
  if (!["bookings", "payments", "technicians"].includes(type ?? "")) return deny(400, "Unknown export type");
  if (!can("reports.view") || !can(need)) return deny(403, `Missing permission ${need}`);

  const supabase = createClient();
  const sid = m.society_id;
  const { data: soc, error: socErr } = await supabase.from("societies").select("timezone, code").eq("id", sid).single();
  if (socErr) return deny(500, socErr.message);
  const { from, to } = resolveRange(sp, soc.timezone ?? undefined);
  const bounds = await Promise.all([
    supabase.rpc("tt_local_ts", { p_society_id: sid, p_date: from, p_time: "00:00" }),
    supabase.rpc("tt_local_ts", { p_society_id: sid, p_date: format(addDays(parseISO(to), 1), "yyyy-MM-dd"), p_time: "00:00" }),
  ]);
  const bErr = bounds.find((b) => b.error)?.error;
  if (bErr) return deny(500, bErr.message);
  const [start, end] = bounds.map((b) => b.data as string);

  let rows: Cell[][];
  try {
    if (type === "technicians") {
      const { data, error } = await supabase.rpc("report_summary", { p_society_id: sid, p_from: from, p_to: to });
      if (error) throw error;
      const techs = (data as { technicians: Record<string, Cell>[] }).technicians;
      rows = [["Technician", "Active", "Assigned", "Declined", "Completed", "Avg hours to complete", "Avg rating", "Ratings", "Complaints"],
        ...techs.map((t) => [t.name, t.active ? "yes" : "no", t.assigned, t.declined, t.completed, t.avg_hours, t.avg_rating, t.ratings, t.complaints])];
    } else if (type === "bookings") {
      const out: Cell[][] = [];
      for (let i = 0; i < MAX_ROWS; i += PAGE) {
        const { data, error } = await supabase.from("bookings")
          .select("reference, created_at, status, priority, source, pricing_type, base_amount, scheduled_start, completed_at, closed_at, cancelled_at, cancel_reason, service_categories(name), apartments(number, buildings(name)), technicians(full_name), payments(amount_payable, amount_paid, status)")
          .eq("society_id", sid).gte("created_at", start).lt("created_at", end)
          .order("created_at", { ascending: true }).range(i, i + PAGE - 1);
        if (error) throw error;
        for (const b of data ?? []) {
          const apt = one(b.apartments as unknown as { number: string; buildings: { name: string } | { name: string }[] } | null);
          const pay = one(b.payments as unknown as { amount_payable: number; amount_paid: number; status: string } | null);
          out.push([b.reference, b.created_at, b.status, b.priority, b.source, one(b.service_categories as unknown as { name: string } | null)?.name,
            apt ? `${one(apt.buildings)?.name ?? ""} ${apt.number}`.trim() : "", one(b.technicians as unknown as { full_name: string } | null)?.full_name,
            b.pricing_type, b.base_amount, can("payments.view") ? pay?.amount_payable : "", can("payments.view") ? pay?.amount_paid : "", can("payments.view") ? pay?.status : "",
            b.scheduled_start, b.completed_at, b.closed_at, b.cancelled_at, b.cancel_reason]);
        }
        if ((data ?? []).length < PAGE) break;
      }
      rows = [["Reference", "Created", "Status", "Priority", "Source", "Category", "Flat", "Technician", "Pricing", "Base amount", "Payable", "Paid", "Payment status", "Scheduled", "Completed", "Closed", "Cancelled", "Cancel reason"], ...out];
    } else {
      const out: Cell[][] = [];
      for (let i = 0; i < MAX_ROWS; i += PAGE) {
        const { data, error } = await supabase.from("payment_transactions")
          .select("paid_at, amount, method, status, reference, notes, payments(bookings(reference)), payment_receipts(receipt_number)")
          .eq("society_id", sid).gte("paid_at", start).lt("paid_at", end)
          .order("paid_at", { ascending: true }).range(i, i + PAGE - 1);
        if (error) throw error;
        for (const t of data ?? []) {
          const p = one(t.payments as unknown as { bookings: { reference: string } | { reference: string }[] } | null);
          out.push([t.paid_at, p ? one(p.bookings)?.reference : "", t.amount, t.method, t.status, t.reference, one(t.payment_receipts as unknown as { receipt_number: string } | null)?.receipt_number, t.notes]);
        }
        if ((data ?? []).length < PAGE) break;
      }
      rows = [["Paid at", "Request", "Amount", "Method", "Status", "Reference", "Receipt", "Notes"], ...out];
    }
  } catch (e) {
    return deny(500, (e as { message?: string }).message ?? "Export failed");
  }

  const filename = `${(soc.code ?? "society").toLowerCase()}-${type}-${from}-to-${to}.csv`;
  return new NextResponse("\ufeff" + toCsv(rows), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${filename}"`, "cache-control": "no-store" },
  });
}
