import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { jobFilterOptions, JOB_GROUPS, listJobs, type JobGroup } from "@/lib/admin";
import { VISIT_PAYMENT_LABEL, type VisitPaymentStatus } from "@/lib/bookings";
import { uuidSchema } from "@/lib/validation/common";
import { shiftDay } from "@/lib/report-range";
import { todayIn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { FilterNav, Pager } from "@/components/admin/filter-nav";
import { JobsTable } from "@/components/admin/jobs";

export const metadata = { title: "Jobs" };

const SIZE = 50;
const DAYS = [["today", "Today"], ["yesterday", "Yesterday"], ["all", "All days"]] as const;
const SHOW = [["all", "All"], ["pending", "Waiting for approval"], ["approved", "Approved"], ["active", "Under way"], ["completed", "Completed"], ["cancelled", "Cancelled"], ["urgent", "Urgent and open"], ["cancel-requests", "Wants to cancel"]] as const;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
type Search = { day?: string; from?: string; to?: string; show?: string; category?: string; society?: string; pro?: string; payment?: string; q?: string; page?: string };

export default async function AdminJobs(props: { searchParams: Promise<Search> }) {
  const sp = await props.searchParams;
  await requireStaff("bookings.view_all");
  const today = todayIn();
  const id = (v?: string) => (uuidSchema.safeParse(v).success ? v : undefined);
  const custom = ISO.test(sp.from ?? "") && ISO.test(sp.to ?? "");
  const day = custom ? "custom" : DAYS.some(([k]) => k === sp.day) ? sp.day! : "today";
  let [from, to] = custom ? [sp.from!, sp.to!].sort() : day === "all" ? [undefined, undefined] : day === "yesterday" ? [shiftDay(today, -1), shiftDay(today, -1)] : [today, today];
  if (custom && Number.isNaN(Date.parse(from!) + Date.parse(to!))) [from, to] = [today, today];
  const show = SHOW.some(([k]) => k === sp.show) ? sp.show! : "all";
  const page = Math.min(1000, Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1));
  const f = { category: id(sp.category), society: id(sp.society), pro: id(sp.pro), payment: sp.payment && sp.payment in VISIT_PAYMENT_LABEL ? sp.payment : undefined, q: sp.q?.slice(0, 40) };
  const [{ rows, total }, options] = await Promise.all([
    listJobs({ ...f, from, to, group: show in JOB_GROUPS ? (show as JobGroup) : undefined, urgentOpen: show === "urgent", wantsCancel: show === "cancel-requests", page, size: SIZE }),
    jobFilterOptions(),
  ]);
  const href = (over: Partial<Search>) => {
    const base: Search = { ...(custom ? { from, to } : { day }), show, ...f, ...over };
    const q = new URLSearchParams(Object.entries(base).filter(([k, v]) => v && !(k === "show" && v === "all") && !(k === "day" && v === "today")) as [string, string][]);
    return `/admin/jobs${q.size ? `?${q}` : ""}`;
  };
  const select = (name: "category" | "society" | "pro", label: string, all: string, list: { id: string; name: string }[]) => (
    <label className="block space-y-1.5 text-sm font-medium">{label}<NativeSelect name={name} defaultValue={f[name] ?? ""} className="font-normal"><option value="">{all}</option>{list.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</NativeSelect></label>
  );
  const extra = Object.values(f).some(Boolean) || custom;

  return (
    <div className="space-y-5">
      <PageHeader title="Jobs" description={from ? "Jobs requested, visited or finished on the days you choose." : "Every job, newest first."} />
      <FilterNav label="Day" items={DAYS.map(([k, label]) => ({ label, href: href({ day: k, from: undefined, to: undefined }), active: day === k }))} />
      <FilterNav label="Status" items={SHOW.map(([k, label]) => ({ label, href: href({ show: k }), active: show === k }))} />
      <details open={extra} className="rounded-2xl border bg-card">
        <summary className="min-h-11 cursor-pointer px-5 py-3 text-sm font-semibold">More filters</summary>
        <form action="/admin/jobs" className="grid gap-4 border-t p-5 sm:grid-cols-2 lg:grid-cols-4">
          {show !== "all" && <input type="hidden" name="show" value={show} />}
          {!custom && <input type="hidden" name="day" value={day} />}
          <label className="block space-y-1.5 text-sm font-medium">From<Input type="date" name="from" defaultValue={custom ? from : ""} className="font-normal" /></label>
          <label className="block space-y-1.5 text-sm font-medium">To<Input type="date" name="to" defaultValue={custom ? to : ""} className="font-normal" /></label>
          {select("category", "Service", "All services", options.categories)}
          {select("society", "Society", "All societies", options.societies)}
          {select("pro", "Pro", "All Pros", options.pros)}
          <label className="block space-y-1.5 text-sm font-medium">Visit charge<NativeSelect name="payment" defaultValue={f.payment ?? ""} className="font-normal"><option value="">Any</option>{(Object.keys(VISIT_PAYMENT_LABEL) as VisitPaymentStatus[]).map((k) => <option key={k} value={k}>{VISIT_PAYMENT_LABEL[k]}</option>)}</NativeSelect></label>
          <label className="block space-y-1.5 text-sm font-medium">Booking ID or pincode<Input name="q" defaultValue={f.q ?? ""} maxLength={40} className="font-normal" /></label>
          <div className="flex items-end gap-2"><Button type="submit">Show jobs</Button>{extra && <Button asChild variant="ghost"><Link href="/admin/jobs">Clear</Link></Button>}</div>
        </form>
      </details>
      <p className="text-sm text-muted-foreground" role="status">{total} job{total === 1 ? "" : "s"}</p>
      <JobsTable rows={rows} />
      <Pager page={page} pages={Math.ceil(total / SIZE)} href={(p) => href({ page: String(p) })} />
    </div>
  );
}
