import Link from "next/link";
import { getCatalogue } from "@/lib/catalogue";
import { inviteLink } from "@/lib/invite-link";
import { ChevronRight, Star, Users } from "lucide-react";
import { requireSocietyAdmin } from "@/lib/auth/context";
import { getSocietyOverview, MEMBERSHIP, proPhotoUrl, type MembershipStatus } from "@/lib/societies";
import { cn, initials } from "@/lib/utils";
import { fmtDate } from "@/lib/bookings";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/misc";
import { CancelInvite, InviteProDialog, ShareInvite } from "@/components/society/admin-side";
import { SocietySwitcher } from "@/components/society/switcher";

export const metadata = { title: "Pros" };

const FILTERS: [string, string, MembershipStatus[]][] = [
  ["pending", "To check", ["pending"]], ["approved", "Approved", ["approved"]], ["stopped", "Not active", ["rejected", "suspended", "revoked"]],
];

export default async function SocietyHome(props: { searchParams: Promise<{ society?: string; show?: string }> }) {
  const ctx = await requireSocietyAdmin();
  const q = await props.searchParams;
  const current = ctx.societies.find((s) => s.id === q.society) ?? ctx.societies[0];
  const [o, cats] = await Promise.all([getSocietyOverview(current.id), getCatalogue()]);
  const n = (keys: MembershipStatus[]) => keys.reduce((t, k) => t + (o.counts[k] ?? 0), 0);
  const filter = FILTERS.find((f) => f[0] === q.show) ?? (n(["pending"]) > 0 ? FILTERS[0] : FILTERS[1]);
  const rows = await Promise.all(o.pros.filter((p) => filter[2].includes(p.status)).map(async (p) => ({ ...p, photo: await proPhotoUrl(p.photo_path) })));
  const many = ctx.societies.length > 1;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Pros in {current.name}</h1>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">Residents get only the Pros you&apos;ve checked and approved.</p>
        </div>
        <InviteProDialog societyId={current.id} society={current.name} trades={cats.map((c) => ({ id: c.id, name: c.name }))} />
      </div>
      <SocietySwitcher societies={ctx.societies} current={current.id} base="/society" />
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-4">
        {([["To check", n(["pending"])], ["Approved Pros", n(["approved"])], ["Jobs under way", o.jobs.active], ["Done in 30 days", o.jobs.completed_30d]] as const).map(([k, v]) => (
          <div key={k} className="flex flex-col-reverse justify-end bg-card px-4 py-3.5"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="font-display text-2xl font-bold tabular-nums">{v}</dd></div>
        ))}
      </dl>
      <nav aria-label="Filter Pros" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link key={f[0]} href={`/society?${new URLSearchParams({ ...(many && { society: current.id }), show: f[0] })}`} aria-current={f === filter ? "page" : undefined}
            className={cn("inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium", f === filter ? "border-transparent bg-brand-deep text-white" : "bg-card hover:border-primary/40")}>{f[1]} ({n(f[2])})</Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState icon={<Users />} title={filter[0] === "pending" ? "Nobody is waiting" : filter[0] === "approved" ? "No approved Pros yet" : "Nobody here"} description={filter[0] === "stopped" ? undefined : "Pros can apply from their app, or you can add one yourself."} />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map((p) => (
            <li key={p.id}>
              <Link href={`/society/pros/${p.id}`} className="flex h-full items-center gap-3 rounded-2xl border bg-card p-4 hover:border-primary/40">
                {p.photo
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={p.photo} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" />
                  : <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-mint font-display font-bold text-brand-deep">{initials(p.name)}</span>}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2"><span className="font-semibold">{p.name}</span><Badge tone={MEMBERSHIP[p.status][1]}>{MEMBERSHIP[p.status][0]}</Badge></span>
                  <span className="block truncate text-sm text-muted-foreground">{p.skills.join(", ")}</span>
                  <span className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
                    {p.status === "pending" ? <span>{p.left ? `${p.left} check${p.left === 1 ? "" : "s"} left` : "Ready for your decision"}</span> : <span>{p.jobs} job{p.jobs === 1 ? "" : "s"} here</span>}
                    {p.rating !== null && <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />{Number(p.rating).toFixed(1)}</span>}
                    {p.status === "approved" && !p.cleared && <span className="font-medium text-amber-800">Can&apos;t get jobs yet</span>}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {o.invites.length > 0 && (
        <section className="space-y-3">
          <div><h2 className="text-lg font-bold">Added by you, not signed up yet</h2><p className="text-sm text-muted-foreground">Send them their link. It opens their form with your details filled in, and works for 30 days.</p></div>
          <ul className="divide-y rounded-2xl border bg-card text-sm">
            {o.invites.map((i) => <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3"><span className="min-w-0 flex-1 basis-48"><span className="font-medium">{i.name}</span><span className="block text-muted-foreground">{i.phone}, added {fmtDate(i.created_at)}</span></span><ShareInvite small name={i.name} phone={i.phone} society={current.name} link={inviteLink(i.token)} /><CancelInvite id={i.id} /></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
