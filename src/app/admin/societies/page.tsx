import { Building2 } from "lucide-react";
import { publicEnv } from "@/lib/env";
import { requireStaff } from "@/lib/auth/context";
import { listAdminSocieties, listCheckItems, listSocietyRequests } from "@/lib/societies";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { fmtDate } from "@/lib/bookings";
import { AccessDecision } from "@/components/admin/society-access";
import { CheckItemDialog, SocietyAdmins, SocietyDialog } from "@/components/admin/societies";

export const metadata = { title: "Societies" };

export default async function Societies() {
  await requireStaff("societies.manage");
  const [societies, checks, requests] = await Promise.all([listAdminSocieties(), listCheckItems(), listSocietyRequests()]);
  return (
    <div className="max-w-5xl space-y-8">
      <PageHeader title="Societies" description="Each society has its own admin who checks and approves Pros. Only Pros approved for a society can get its jobs." actions={<SocietyDialog />} />
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-secondary px-4 py-3 text-sm"><Building2 className="h-4 w-4 text-primary" aria-hidden /><span className="font-semibold">Society Admin Login:</span><span className="break-all">{publicEnv.appUrl()}/society</span><span className="text-muted-foreground">Send this to the admins you add below.</span></p>
      {requests.length > 0 && (
        <section aria-labelledby="asks" className="space-y-3">
          <div><h2 id="asks" className="font-display text-lg font-bold">Asking to be a society admin</h2><p className="text-sm text-muted-foreground">Call them and make sure they really manage the society. A society admin can approve Pros and see their ID documents.</p></div>
          <ul className="grid gap-4 lg:grid-cols-2">
            {requests.map((r) => (
              <li key={r.id} className="min-w-0 space-y-4 rounded-2xl border border-amber-200 bg-amber-50 p-5">
                <div><h3 className="flex flex-wrap items-center gap-2 font-display text-lg font-bold"><span className="min-w-0 break-words">{r.name}</span>{r.is_new && <Badge tone="amber">New society</Badge>}</h3><p className="text-sm text-muted-foreground">{r.area}, {r.city} {r.pincode}</p></div>
                <div className="text-sm"><p className="break-words font-medium">{r.contact_name}, {r.position}</p><p className="break-all"><a href={`tel:${r.phone}`} className="font-medium text-brand-deep underline underline-offset-4">{r.phone}</a></p><p className="break-all text-muted-foreground">{r.email}</p><p className="text-muted-foreground">Asked {fmtDate(r.created_at)}{r.is_new ? ". Approving also adds this society." : r.admins > 0 ? `. This society already has ${r.admins} admin${r.admins === 1 ? "" : "s"}.` : ""}</p></div>
                <AccessDecision id={r.id} name={r.contact_name} society={r.name} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {societies.length === 0 ? <EmptyState title="No societies yet" description="Add the first one and give it an admin. Until a society approves a Pro, no booking can be approved." /> : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {societies.map((s) => (
            <li key={s.id} className="min-w-0 space-y-4 rounded-2xl border bg-card p-5">
              <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><h2 className="flex flex-wrap items-center gap-2 font-display text-lg font-bold">{s.name}{!s.is_active && <Badge tone="neutral">Off</Badge>}</h2><p className="text-sm text-muted-foreground">{s.area}, {s.city} {s.pincode}</p></div><SocietyDialog society={s} /></div>
              <dl className="grid grid-cols-3 gap-2 text-sm">{([["Approved Pros", s.approved], ["To check", s.pending], ["Jobs", s.jobs]] as const).map(([k, v]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-display text-xl font-bold tabular-nums">{v}</dd></div>)}</dl>
              <div className="border-t pt-4"><h3 className="mb-2 text-sm font-semibold">Society admins</h3><SocietyAdmins society={s} /></div>
            </li>
          ))}
        </ul>
      )}
      <section className="space-y-3">
        <div className="flex items-end justify-between gap-3"><div><h2 className="font-display text-lg font-bold">Checks before approval</h2><p className="text-sm text-muted-foreground">Every society uses this list. Customers are told only that a society approved the Pro.</p></div><CheckItemDialog nextOrder={Math.max(0, ...checks.map((c) => c.display_order)) + 10} /></div>
        <ol className="divide-y rounded-2xl border bg-card">
          {checks.map((c) => <li key={c.key} className="flex items-center gap-4 px-5 py-3.5 text-sm"><div className="min-w-0 flex-1"><p className={c.is_active ? "font-medium" : "font-medium text-muted-foreground line-through"}>{c.label}</p><p className="text-muted-foreground">{c.help}</p></div>{c.is_active && c.is_critical && <Badge tone="amber">Safety</Badge>}{c.is_active && <Badge tone={c.is_required ? "green" : "neutral"}>{c.is_required ? "Required" : "Optional"}</Badge>}<CheckItemDialog item={c} /></li>)}
        </ol>
      </section>
    </div>
  );
}
