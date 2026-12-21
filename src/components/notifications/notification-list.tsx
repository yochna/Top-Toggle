"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { fmtDateTime } from "@/lib/bookings";
import { cn } from "@/lib/utils";
import { markNotificationsRead } from "@/lib/actions/notifications";

type Row = { id: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string };

export function NotificationList({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const unread = rows.filter((r) => !r.read_at).length;
  if (!rows.length) return <EmptyState icon={<Bell />} title="No notifications" description="Updates about your requests and jobs appear here." />;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{unread ? `${unread} unread` : "All caught up"}</p>
        {unread > 0 && (
          <Button size="sm" variant="ghost" loading={pending} onClick={() => start(async () => { await markNotificationsRead(); router.refresh(); })}>
            <CheckCheck />Mark all read
          </Button>
        )}
      </div>
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {rows.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              className={cn("flex w-full gap-3 px-4 py-3 text-left hover:bg-muted/60", !n.read_at && "bg-secondary/40")}
              onClick={() =>
                start(async () => {
                  if (!n.read_at) await markNotificationsRead([n.id]);
                  if (n.link) router.push(n.link);
                  else router.refresh();
                })
              }
            >
              <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-primary")} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className={cn("block text-sm", !n.read_at && "font-semibold")}>{n.title}</span>
                <span className="block text-sm text-muted-foreground">{n.body}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{fmtDateTime(n.created_at)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
