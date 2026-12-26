"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTransition } from "react";
import { AlertTriangle, Bell, BriefcaseBusiness, CheckCheck, FileText, IndianRupee, MessageCircle, ShieldCheck, Star, Truck, XCircle, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { markNotificationsRead } from "@/lib/actions/notifications";
import { recheckAlerts } from "./live-alerts";
import type { NotificationRow } from "@/lib/notifications";
import { reach } from "@/lib/reach";

type Look = { icon: LucideIcon; tone: string };
const GREEN = "bg-brand-mint text-brand-deep", AMBER = "bg-amber-100 text-amber-900", RED = "bg-red-50 text-red-700";
/** First match wins, so the specific ones come first. */
const LOOKS: [RegExp, Look][] = [
  [/cancelled|rejected|suspended/, { icon: XCircle, tone: RED }],
  [/missed|stuck|late$|overrun|invalid|pending$|held|recheck|society_c|closed_with|phone_change$|refund_due|disputed|unclaimed|needs_attention|released|details_changed/, { icon: AlertTriangle, tone: AMBER }],
  [/^(payment|dues|visit_fee)/, { icon: IndianRupee, tone: GREEN }],
  [/^estimate|awaiting_approval/, { icon: FileText, tone: AMBER }],
  [/^(complaint|help|whatsapp)/, { icon: MessageCircle, tone: AMBER }],
  [/on_the_way|arrived/, { icon: Truck, tone: GREEN }],
  [/^rating/, { icon: Star, tone: AMBER }],
  [/^pro\./, { icon: ShieldCheck, tone: GREEN }],
  [/^(job|booking)/, { icon: BriefcaseBusiness, tone: GREEN }],
];
const lookOf = (event: string) => LOOKS.find(([re]) => re.test(event))?.[1] ?? { icon: Bell, tone: GREEN };

const tz = "Asia/Kolkata";
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
const dayName = new Intl.DateTimeFormat("en-IN", { timeZone: tz, weekday: "short", day: "numeric", month: "short" });
const clock = new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit" });

function byDay(rows: NotificationRow[]) {
  const today = dayKey.format(new Date()), yesterday = dayKey.format(new Date(Date.now() - 86_400_000));
  const days: { label: string; rows: NotificationRow[] }[] = [];
  for (const r of rows) {
    const d = new Date(r.created_at), k = dayKey.format(d);
    const label = k === today ? "Today" : k === yesterday ? "Yesterday" : dayName.format(d);
    if (days[days.length - 1]?.label === label) days[days.length - 1].rows.push(r);
    else days.push({ label, rows: [r] });
  }
  return days;
}

export function NotificationList({ rows }: { rows: NotificationRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const unread = rows.filter((r) => !r.read_at).length;
  if (!rows.length) return <EmptyState icon={<Bell />} title="No alerts yet" description="We'll tell you here when something happens with a job." />;
  return (
    <div className="space-y-6">
      <div className="flex min-h-9 items-center justify-between">
        <p className="text-sm text-muted-foreground">{unread ? `${unread} new` : "You've seen everything"}</p>
        {unread > 0 && (
          <Button size="sm" variant="ghost" loading={pending} onClick={() => start(async () => { const r = await reach(() => markNotificationsRead()); if (r && !r.ok) return void toast.error(r.error); recheckAlerts(); router.refresh(); })}>
            <CheckCheck />Mark all read
          </Button>
        )}
      </div>
      {byDay(rows).map((day) => (
        <section key={day.label}>
          <h2 className="mb-2 text-sm font-semibold">{day.label}</h2>
          <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
            {day.rows.map((n) => {
              const { icon: I, tone } = lookOf(n.event);
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    className="flex w-full gap-3 px-4 py-3.5 text-left hover:bg-muted/60"
                    onClick={() => start(async () => {
                      if (!n.read_at) { await reach(() => markNotificationsRead([n.id])); recheckAlerts(); }
                      if (n.link) router.push(n.link);
                      else router.refresh();
                    })}
                  >
                    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", tone)}><I className="h-4 w-4" aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className={cn("min-w-0 flex-1 text-sm", n.read_at ? "font-medium" : "font-bold")}>{n.title}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{clock.format(new Date(n.created_at))}</span>
                        {!n.read_at && <span className="h-2 w-2 shrink-0 self-center rounded-full bg-primary"><span className="sr-only">New</span></span>}
                      </span>
                      <span className="mt-0.5 block break-words text-sm text-muted-foreground">{n.body}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
