import Link from "next/link";
import { addDays, format, parseISO } from "date-fns";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { fmtDateTime } from "@/lib/bookings";
import { PageHeader } from "@/components/ui/misc";

export const metadata = { title: "Audit log" };

const PAGE = 50;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const SAFE = /^[a-z0-9_.]{1,64}$/;

type SP = { action?: string; entity?: string; from?: string; to?: string; page?: string };

export default async function AuditPage({ searchParams: sp }: { searchParams: SP }) {
  const { membership } = await requirePermission("admin", "audit.view");
  const sid = membership.society_id;
  const supabase = createClient();
  const page = Math.max(1, Math.min(1000, Number.parseInt(sp.page ?? "1", 10) || 1));

  let q = supabase.from("audit_logs").select("id, actor_id, action, entity, entity_id, details, created_at", { count: "exact" })
    .eq("society_id", sid).order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  if (sp.action && SAFE.test(sp.action)) q = q.eq("action", sp.action);
  if (sp.entity && SAFE.test(sp.entity)) q = q.eq("entity", sp.entity);
  const bound = async (d: string) => (await supabase.rpc("tt_local_ts", { p_society_id: sid, p_date: d, p_time: "00:00" })).data as string;
  if (sp.from && ISO.test(sp.from)) q = q.gte("created_at", await bound(sp.from));
  if (sp.to && ISO.test(sp.to)) q = q.lt("created_at", await bound(format(addDays(parseISO(sp.to), 1), "yyyy-MM-dd")));

  const [{ data, count, error }, { data: facets }] = await Promise.all([
    q,
    supabase.from("audit_logs").select("action, entity").eq("society_id", sid).order("created_at", { ascending: false }).limit(1000),
  ]);
  if (error) throw new Error(error.message);
  const actions = Array.from(new Set((facets ?? []).map((f) => f.action))).sort();
  const entities = Array.from(new Set((facets ?? []).map((f) => f.entity))).sort();
  const actorIds = Array.from(new Set((data ?? []).map((r) => r.actor_id).filter(Boolean))) as string[];
  const { data: people } = actorIds.length ? await supabase.from("profiles").select("id, full_name, email").in("id", actorIds) : { data: [] };
  const who = (id: string | null) => {
    if (!id) return "System";
    const p = people?.find((x) => x.id === id);
    return p?.full_name || p?.email || "Unknown user";
  };
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  const link = (n: number) => `/admin/audit?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => k !== "page" && v)), page: String(n) })}`;

  return (
    <>
      <PageHeader title="Audit log" description="Every change to settings, members, bookings and payments. Entries cannot be edited or deleted." />
      <form action="/admin/audit" className="mb-4 flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Action
          <select name="action" defaultValue={sp.action ?? ""} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground"><option value="">All</option>{actions.map((a) => <option key={a}>{a}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Entity
          <select name="entity" defaultValue={sp.entity ?? ""} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground"><option value="">All</option>{entities.map((a) => <option key={a}>{a}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">From<input type="date" name="from" defaultValue={sp.from} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" /></label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">To<input type="date" name="to" defaultValue={sp.to} className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" /></label>
        <button className="h-9 rounded-md border px-3 font-medium hover:bg-muted">Filter</button>
        <Link href="/admin/audit" className="h-9 px-2 leading-9 text-muted-foreground hover:underline">Clear</Link>
      </form>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-4 py-2.5">When</th><th className="px-4 py-2.5">Who</th><th className="px-4 py-2.5">Action</th><th className="px-4 py-2.5">Entity</th><th className="px-4 py-2.5">Details</th></tr>
          </thead>
          <tbody className="divide-y align-top">
            {(data ?? []).map((r) => {
              const details = r.details && Object.keys(r.details).length ? JSON.stringify(r.details, null, 2) : null;
              return (
                <tr key={r.id} data-testid="audit-row">
                  <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{fmtDateTime(r.created_at)}</td>
                  <td className="px-4 py-2.5">{who(r.actor_id)}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{r.action}</td>
                  <td className="px-4 py-2.5"><span className="font-mono text-xs">{r.entity}</span>{r.entity_id && <div className="font-mono text-[11px] text-muted-foreground">{r.entity_id.slice(0, 8)}</div>}</td>
                  <td className="px-4 py-2.5">{details ? (
                    <details><summary className="cursor-pointer text-xs text-primary">View</summary><pre className="mt-1 max-w-md overflow-x-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-[11px]">{details}</pre></details>
                  ) : <span className="text-muted-foreground">—</span>}</td>
                </tr>
              );
            })}
            {!data?.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">No entries match.</td></tr>}
          </tbody>
        </table>
      </div>
      <nav className="mt-3 flex items-center justify-between text-sm" aria-label="Pagination">
        <span className="text-muted-foreground">{count ?? 0} entries · page {page} of {pages}</span>
        <div className="flex gap-2">
          {page > 1 && <Link href={link(page - 1)} className="rounded-md border px-3 py-1.5 hover:bg-muted">Previous</Link>}
          {page < pages && <Link href={link(page + 1)} className="rounded-md border px-3 py-1.5 hover:bg-muted">Next</Link>}
        </div>
      </nav>
    </>
  );
}
