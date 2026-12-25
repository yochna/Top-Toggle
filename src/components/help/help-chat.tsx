"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const OPEN = "tt-help-open";
export const openHelp = () => window.dispatchEvent(new Event(OPEN));

// Loaded on the first tap, so it costs other pages nothing.
const HelpPanel = dynamic(() => import("./help-panel").then((m) => m.HelpPanel), { ssr: false });

const AWAY = ["/admin", "/pro", "/login", "/signup", "/forgot-password", "/reset-password", "/auth"];

/** The help chat for customers and visitors. */
export function HelpChat() {
  const pathname = usePathname() || "";
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const show = () => { setLoaded(true); setOpen(true); };
    window.addEventListener(OPEN, show);
    return () => window.removeEventListener(OPEN, show);
  }, []);

  if (AWAY.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;
  // These pages use the space: booking has its own buttons, and a job page has the arrival code and its own help link.
  const button = pathname !== "/app/book" && !pathname.startsWith("/app/jobs/");
  return (
    <>
      {button && (
        <button
          type="button"
          onClick={openHelp}
          aria-label="Need help? Open the chat"
          className={cn(
            "fixed right-4 z-20 inline-flex h-12 items-center gap-2 rounded-full bg-primary px-3.5 text-sm font-semibold text-white shadow-raised transition-colors hover:bg-brand-deep focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 sm:right-6 sm:px-4",
            // The signed-in app has a tab bar along the bottom at every width.
            /^\/(app|society)(\/|$)/.test(pathname) ? "bottom-[calc(5.5rem+env(safe-area-inset-bottom))]" : "bottom-6",
          )}
        >
          <MessageCircle className="h-5 w-5" aria-hidden />
          <span className="hidden sm:inline">Need help?</span>
        </button>
      )}
      {loaded && <HelpPanel open={open} onOpenChange={setOpen} member={pathname.startsWith("/app")} />}
    </>
  );
}
