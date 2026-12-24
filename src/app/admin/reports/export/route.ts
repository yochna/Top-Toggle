import { NextResponse, type NextRequest } from "next/server";
import { addDays, format, parseISO } from "date-fns";
import { logPrivateView } from "@/lib/audit";
import { getContext } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/booking-detail";
import { resolveRange } from "@/lib/report-range";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

const PAGE = 1000;
const MAX_ROWS = 20000;
type Cell = string | number | boolean | null | undefined;
const deny = (status: number, error: string) => NextResponse.json({ error }, { status });

/** CSV exports for the reports page. Reads go through RLS with the caller's session. */
export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx) return deny(401, "Sign in required");
  const sp = Object.fromEntries(req.nextUrl.searchParams);
  const type = sp.type;
  if (!["jobs", "payments", "pros"].includes(type ?? "")) return deny(400, "Unknown export type");
  const need = type === "payments" ? "payments.view" : "reports.view";
  if (!ctx.can("reports.view") || !ctx.can(need)) return deny(403, `Missing permission ${need}`);
  const money = ctx.can("payments.view");

  const supabase = await createClient();
  const { from, to } = resolveRange(sp);
  const bounds = await Promise.all([
    supabase.rpc("tt_local_ts", { p_date: from, p_time: "00:00" }),
    supabase.rpc("tt_local_ts", { p_date: format(addDays(parseISO(to), 1), "yyyy-MM-dd"), p_time: "00:00" }),
  ]);
  const bErr = bounds.find((b) => b.error)?.error;
  if (bErr) {
    console.error("[export]", bErr.message);
    return deny(500, "Export failed");
  }
  const [start, end] = bounds.map((b) => b.data as string);

  let rows: Cell[][];
  try {
    if (type === "pros") {
      const { data, error } = await supabase.rpc("report_summary", { p_from: from, p_to: to });
      if (error) throw error;
      const pros = (data as { pros: Record<string, Cell>[] }).pros;
      rows = [["Pro", "Status", "Jobs given", "Given back", "Completed", "Avg hours to complete", "Avg rating", "Ratings", "Complaints"],
        ...pros.map((t) => [t.name, t.status, t.claimed, t.released, t.completed, t.avg_hours, t.avg_rating, t.ratings, t.complaints])];
    } else if (type === "jobs") {
      const out: Cell[][] = [];
      for (let i = 0; i < MAX_ROWS; i += PAGE) {
        const { data, error } = await supabase.from("bookings")
          .select("reference, created_at, status, priority, pincode, address, pricing_type, base_amount, preferred_start, claimed_at, assigned_by, completed_at, closed_at, cancelled_at, cancel_reason, service_categories(name), service_subcategories(name), pros!bookings_pro_id_fkey(full_name), payments(amount_payable, amount_paid, status)")
          .gte("created_at", start).lt("created_at", end)
          .order("created_at", { ascending: true }).range(i, i + PAGE - 1);
        if (error) throw error;
        for (const b of data ?? []) {
          const pay = one(b.payments as unknown as { amount_payable: number; amount_paid: number; status: string } | null);
          out.push([b.reference, b.created_at, b.status, b.priority, one(b.service_categories as unknown as { name: string } | null)?.name,
            one(b.service_subcategories as unknown as { name: string } | null)?.name, (b.address as { area?: string } | null)?.area, b.pincode,
            one(b.pros as unknown as { full_name: string } | null)?.full_name, b.claimed_at ? (b.assigned_by ? "staff" : "pro") : "",
            b.pricing_type, b.base_amount, money ? pay?.amount_payable : "", money ? pay?.amount_paid : "", money ? pay?.status : "",
            b.preferred_start, b.claimed_at, b.completed_at, b.closed_at, b.cancelled_at, b.cancel_reason]);
        }
        if ((data ?? []).length < PAGE) break;
      }
      rows = [["Reference", "Posted", "Status", "Priority", "Service", "Issue", "Area", "Pincode", "Pro", "Chosen by", "Pricing", "Base amount", "Payable", "Paid", "Payment status", "Window start", "Approved", "Completed", "Closed", "Cancelled", "Cancel reason"], ...out];
    } else {
      const out: Cell[][] = [];
      for (let i = 0; i < MAX_ROWS; i += PAGE) {
        const { data, error } = await supabase.from("payment_transactions")
          .select("paid_at, amount, method, status, reference, notes, recorded_by_pro, payments(bookings(reference)), payment_receipts(receipt_number)")
          .gte("paid_at", start).lt("paid_at", end)
          .order("paid_at", { ascending: true }).range(i, i + PAGE - 1);
        if (error) throw error;
        for (const t of data ?? []) {
          const p = one(t.payments as unknown as { bookings: { reference: string } | { reference: string }[] } | null);
          out.push([t.paid_at, p ? one(p.bookings)?.reference : "", t.amount, t.method, t.status, t.reference, t.recorded_by_pro ? "pro" : "staff",
            one(t.payment_receipts as unknown as { receipt_number: string } | null)?.receipt_number, t.notes]);
        }
        if ((data ?? []).length < PAGE) break;
      }
      rows = [["Paid at", "Job", "Amount", "Method", "Status", "Reference", "Recorded by", "Receipt", "Notes"], ...out];
    }
  } catch (e) {
    console.error("[export]", (e as { message?: string }).message);
    return deny(500, "Export failed. Try a shorter period.");
  }

  await logPrivateView("export", null, `${type} ${from} to ${to}, ${rows.length - 1} rows`);
  return new NextResponse("\ufeff" + toCsv(rows as (string | number | null | undefined)[][]), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="taptoggle-${type}-${from}-to-${to}.csv"`, "cache-control": "no-store" },
  });
}
