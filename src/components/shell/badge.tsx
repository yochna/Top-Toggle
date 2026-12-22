"use client";

import { Suspense, use } from "react";
import { useUnread } from "@/components/notifications/live-alerts";
import { cn } from "@/lib/utils";

function Count({ count, className }: { count: Promise<number>; className?: string }) {
  const first = use(count);
  const n = useUnread() ?? first;
  if (!n) return null;
  return <span className={cn("rounded-full bg-primary text-center font-semibold text-white", className)}>{n > 99 ? "99+" : n}<span className="sr-only"> unread</span></span>;
}

/** An unread count that fills in when it arrives. */
export function Badge(props: { count: Promise<number>; className?: string }) {
  return <Suspense fallback={null}><Count {...props} /></Suspense>;
}
