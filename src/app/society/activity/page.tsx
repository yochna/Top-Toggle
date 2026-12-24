import Link from "next/link";
import { requireSocietyAdmin } from "@/lib/auth/context";
import { getSocietyOverview, SOCIETY_EVENT } from "@/lib/societies";
import { fmtDateTime } from "@/lib/bookings";
import { EmptyState } from "@/components/ui/misc";
import { SocietySwitcher } from "@/components/society/switcher";

export const metadata = { title: "Activity" };

export default async function SocietyActivity(props: { searchParams: Promise<{ society?: string }> }) {
  const ctx = await requireSocietyAdmin();
  const q = await props.searchParams;
  const current = ctx.societies.find((s) => s.id === q.society) ?? ctx.societies[0];
  const { activity } = await getSocietyOverview(current.id);
  return (
    <div className="space-y-5">
      <div><h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Activity</h1><p className="mt-1 text-sm text-muted-foreground">Every check and decision in {current.name}, and who made it. Nobody can edit this record.</p></div>
      <SocietySwitcher societies={ctx.societies} current={current.id} base="/society/activity" />
      {activity.length === 0 ? <EmptyState title="Nothing yet" description="Applications, checks and decisions show here." /> : (
        <ol className="divide-y rounded-2xl border bg-card text-sm">
          {activity.map((a) => (
            <li key={a.id}>
              <Link href={`/society/pros/${a.membership_id}`} className="block px-4 py-3 hover:bg-muted/50">
                <span className="font-medium">{a.pro}</span>: {SOCIETY_EVENT[a.event] ?? a.event}
                {a.note && <span className="block text-muted-foreground">{a.note}</span>}
                <span className="block text-xs text-muted-foreground">{fmtDateTime(a.created_at)}{a.actor ? `, ${a.actor}` : ""}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
