import Link from "next/link";
import { requireStaff } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/booking-detail";
import { fmtDateTime, LOW_RATING, timeAgo } from "@/lib/bookings";
import { FEEDBACK_KIND, FEEDBACK_STATUS } from "@/lib/validation/feedback";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Stars } from "@/components/billing/review";
import { FilterNav, Pager } from "@/components/admin/filter-nav";
import { FeedbackUpdate, HandleReview } from "@/components/admin/feedback";

export const metadata = { title: "Feedback" };
const SIZE = 25;
type Item = { id: string; reference: string; kind: keyof typeof FEEDBACK_KIND; message: string; user_id: string | null; name: string | null; contact: string | null; page: string | null; screenshot_path: string | null; status: keyof typeof FEEDBACK_STATUS; notes: string | null; resolution: string | null; created_at: string };

export default async function Feedback(props: { searchParams: Promise<{ view?: string; page?: string }> }) {
  const sp = await props.searchParams;
  const ctx = await requireStaff("complaints.view");
  const view = ["open", "resolved", "ratings"].includes(sp.view ?? "") ? sp.view! : "open";
  const page = Math.min(1000, Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1));
  const canManage = ctx.can("complaints.manage");
  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader title="Feedback" description="Messages from the website and low ratings. Customers are told you aim to reply within 48 to 72 hours." />
      <FilterNav label="Feedback" items={([["open", "To do"], ["ratings", "Low ratings"], ["resolved", "Resolved"]] as const).map(([k, label]) => ({ label, href: `/admin/feedback?view=${k}`, active: k === view }))} />
      {view === "ratings" ? <Ratings page={page} canManage={canManage} /> : <Messages view={view} page={page} canManage={canManage} />}
    </div>
  );
}

async function Messages({ view, page, canManage }: { view: string; page: number; canManage: boolean }) {
  const s = await createClient();
  let q = s.from("site_feedback").select("id, reference, kind, message, user_id, name, contact, page, screenshot_path, status, notes, resolution, created_at", { count: "exact" });
  q = view === "resolved" ? q.eq("status", "resolved").order("created_at", { ascending: false }) : q.neq("status", "resolved").order("created_at");
  const { data, error, count } = await q.range((page - 1) * SIZE, page * SIZE - 1);
  if (error && error.code !== "PGRST103") throw new Error(error.message);
  const rows = (data ?? []) as Item[];
  const paths = rows.map((r) => r.screenshot_path).filter(Boolean) as string[];
  const { data: signed } = paths.length ? await s.storage.from("feedback").createSignedUrls(paths, 600) : { data: [] };
  if (!rows.length) return <EmptyState title={view === "resolved" ? "Nothing resolved yet" : "Nothing to do"} description="New messages show up here and in your notifications." />;
  return (
    <>
      <ul className="space-y-4">
        {rows.map((r) => {
          const shot = signed?.find((x) => x.path === r.screenshot_path)?.signedUrl;
          return (
            <li key={r.id} className="grid gap-5 rounded-2xl border bg-card p-5 md:grid-cols-[minmax(0,1fr)_18rem]">
              <div className="min-w-0 space-y-3 text-sm">
                <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{FEEDBACK_KIND[r.kind]}</span><Badge tone={FEEDBACK_STATUS[r.status][1]}>{FEEDBACK_STATUS[r.status][0]}</Badge><span className="text-muted-foreground">{r.reference}, {timeAgo(r.created_at)}</span></p>
                <p className="whitespace-pre-wrap break-words text-base">{r.message}</p>
                <p className="text-muted-foreground">{r.user_id ? <>Signed in{r.name ? ` as ${r.name}` : ""}</> : r.name || "Visitor"}{r.contact ? <>, reply to <span className="select-all text-foreground">{r.contact}</span></> : r.user_id ? "" : ", no contact left"}{r.page ? `, sent from ${r.page}` : ""}</p>
                {shot && <a href={shot} target="_blank" rel="noreferrer" className="inline-block font-medium text-brand-deep underline underline-offset-4">Open screenshot</a>}
              </div>
              {canManage ? <FeedbackUpdate key={`${r.status}${r.resolution}`} id={r.id} status={r.status} notes={r.notes} resolution={r.resolution} account={!!r.user_id} /> : r.resolution && <p className="text-sm">{r.resolution}</p>}
            </li>
          );
        })}
      </ul>
      <Pager page={page} pages={Math.ceil((count ?? 0) / SIZE)} href={(p) => `/admin/feedback?view=${view}&page=${p}`} />
    </>
  );
}

async function Ratings({ page, canManage }: { page: number; canManage: boolean }) {
  const s = await createClient();
  const { data, error, count } = await s.from("reviews").select("id, rating, comment, created_at, booking_id, pro_id, handled_at, handled_note, bookings(reference), pros(full_name)", { count: "exact" })
    .lte("rating", LOW_RATING).order("handled_at", { ascending: true, nullsFirst: true }).order("created_at", { ascending: false }).range((page - 1) * SIZE, page * SIZE - 1);
  if (error && error.code !== "PGRST103") throw new Error(error.message);
  if (!data?.length) return <EmptyState title="No low ratings" description={`Ratings of ${LOW_RATING} stars or fewer show up here with the customer's reason.`} />;
  return (
    <>
      <ul className="divide-y rounded-2xl border bg-card">
        {data.map((r) => (
          <li key={r.id} className="flex flex-wrap items-start gap-4 p-5 text-sm">
            <div className="min-w-[14rem] flex-1 space-y-2">
              <p className="flex flex-wrap items-center gap-2"><Stars rating={r.rating} /><Link href={`/admin/jobs/${r.booking_id}`} className="font-semibold hover:underline">{one(r.bookings as unknown as { reference: string })?.reference}</Link>{r.pro_id && <Link href={`/admin/pros/${r.pro_id}`} className="text-muted-foreground hover:underline">{one(r.pros as unknown as { full_name: string })?.full_name}</Link>}</p>
              <p className="whitespace-pre-wrap break-words text-base">{r.comment || "No reason given (rated before reasons were required)."}</p>
              <p className="text-muted-foreground">{fmtDateTime(r.created_at)}{r.handled_note ? `. Handled: ${r.handled_note}` : ""}</p>
            </div>
            {canManage && !r.handled_at && <HandleReview id={r.id} />}
          </li>
        ))}
      </ul>
      <Pager page={page} pages={Math.ceil((count ?? 0) / SIZE)} href={(p) => `/admin/feedback?view=ratings&page=${p}`} />
    </>
  );
}
