"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";

type Latest = { id: string; title: string; body: string; link: string | null; created_at: string };

let unread: number | null = null;
const listeners = new Set<() => void>();
const setUnread = (n: number) => { if (n !== unread) { unread = n; listeners.forEach((l) => l()); } };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Null until the first check, when the server's own count is still right. */
export const useUnread = () => useSyncExternalStore(subscribe, () => unread, () => null);

const SEEN = "tt-alerts-seen";
const EVERY = 30_000;
const RECHECK = "tt-alerts-recheck";
/** After marking alerts read, so the badge doesn't wait for the timer. */
export const recheckAlerts = () => window.dispatchEvent(new Event(RECHECK));

/** Keeps the badge right and shows new alerts while the app is open. */
export function LiveAlerts({ portal }: { portal: "/app" | "/pro" | "/society" | "/admin" }) {
  const router = useRouter();
  const pathname = usePathname();
  const path = useRef(pathname);

  useEffect(() => {
    let stopped = false;
    async function check() {
      if (stopped || document.visibilityState !== "visible") return;
      const res = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ portal, path: path.current }) }).catch(() => null);
      if (stopped || !res?.ok) return;
      const { unread: n, latest } = (await res.json()) as { unread: number; latest: Latest[] };
      setUnread(n);
      const seen = sessionStorage.getItem(SEEN + portal);
      if (latest[0]) sessionStorage.setItem(SEEN + portal, latest[0].created_at);
      else if (!seen) sessionStorage.setItem(SEEN + portal, "0");
      if (!seen) return; // first look: the badge already covers these
      const fresh = latest.filter((l) => l.created_at > seen);
      if (!fresh.length) return;
      for (const a of fresh.slice(0, 2).reverse()) {
        toast(a.title, { id: a.id, description: a.body, duration: 8000, ...(a.link && a.link !== path.current ? { action: { label: "Open", onClick: () => router.push(a.link as string) } } : {}) });
      }
      router.refresh();
    }
    const again = () => void check();
    path.current = pathname;
    again();
    const t = window.setInterval(again, EVERY);
    document.addEventListener("visibilitychange", again);
    window.addEventListener(RECHECK, again);
    navigator.serviceWorker?.addEventListener("message", again);
    return () => {
      stopped = true;
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener(RECHECK, again);
      navigator.serviceWorker?.removeEventListener("message", again);
    };
  }, [portal, pathname, router]);
  return null;
}
