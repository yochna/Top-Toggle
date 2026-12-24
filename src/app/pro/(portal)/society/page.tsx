import { Building2, ShieldCheck } from "lucide-react";
import { requirePro } from "@/lib/auth/context";
import { getMyPro } from "@/lib/pro";
import { getMySocieties, listSocieties, MEMBERSHIP } from "@/lib/societies";
import { fmtDate } from "@/lib/bookings";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/misc";
import { ApplyToSociety, InviteCard } from "@/components/society/pro-side";

export const metadata = { title: "Societies" };

export default async function ProSocietyPage() {
  await requirePro();
  const [pro, mine, all] = await Promise.all([getMyPro(), getMySocieties(), listSocieties()]);
  const taken = new Set([...mine.memberships.filter((m) => m.status !== "rejected").map((m) => m.society_id), ...mine.invites.map((i) => i.society_id)]);
  const pins = [pro?.basePincode, ...(pro?.servicePincodes ?? [])];
  const near = (p: string) => (pins.includes(p) ? 0 : 1);
  const open = all.filter((s) => !taken.has(s.id)).sort((a, b) => near(a.pincode) - near(b.pincode) || a.name.localeCompare(b.name));
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Societies</h1>
        <p className="mt-1 text-sm text-muted-foreground">Customers get only society-approved Pros. You can get jobs once at least one society has approved you.</p>
      </div>
      {mine.cleared && <p className="flex items-center gap-3 rounded-2xl bg-secondary p-4 text-sm font-medium text-secondary-foreground"><ShieldCheck className="h-5 w-5 shrink-0 text-primary" aria-hidden />You&apos;re approved. Go on duty so our team can give you jobs.</p>}
      {mine.invites.map((i) => <InviteCard key={i.society_id} id={i.society_id} name={i.name} area={i.area} />)}
      {mine.memberships.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Your applications</h2>
          <ul className="space-y-3">
            {mine.memberships.map((m) => (
              <li key={m.id} className="rounded-2xl border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{m.name}</p><Badge tone={MEMBERSHIP[m.status][1]}>{MEMBERSHIP[m.status][0]}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">{m.area}, {m.city}. {m.decided_at ? `Decided ${fmtDate(m.decided_at)}` : `Applied ${fmtDate(m.applied_at)}`}</p>
                {m.reason && m.status !== "approved" && <p className="mt-2 rounded-xl bg-muted px-3 py-2 text-sm">{m.reason}</p>}
                {m.status === "pending" && m.left.length > 0 && <p className="mt-2 text-sm">Still to be checked: {m.left.join(", ").toLowerCase()}.</p>}
                {m.status === "rejected" && <div className="mt-3"><ApplyToSociety societies={[{ id: m.society_id, name: m.name, area: m.area }]} again /></div>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-3 rounded-2xl border bg-card p-4">
        <h2 className="text-lg font-bold">Apply to a society</h2>
        <p className="text-sm text-muted-foreground">Its admin checks your photo ID, phone, address, experience and references. They may call you or ask to meet.</p>
        {open.length ? <ApplyToSociety societies={open} /> : <EmptyState icon={<Building2 />} title={all.length ? "You've applied everywhere" : "No societies yet"} description={all.length ? undefined : "We'll add societies soon. You'll be able to apply here."} />}
      </section>
    </div>
  );
}
