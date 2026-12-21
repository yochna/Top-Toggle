"use client";

import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";

const HIDDEN_PATHS = ["/login", "/signup", "/forgot-password", "/reset-password", "/auth"];

/** Free click-to-chat support. Hidden unless a dedicated business number is configured. */
export function WhatsAppSupport() {
  const number = dispatchWhatsAppNumber();
  const pathname = usePathname() || "";

  if (!number) return null;
  if (pathname.startsWith("/admin") || pathname.startsWith("/pro")) return null;
  if (HIDDEN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;

  const href = waMeLink(number, "Hi Tap & Toggle, I need help with a booking.");
  if (!href) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with Tap & Toggle support on WhatsApp"
      className="fixed bottom-20 right-4 z-40 inline-flex h-12 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-white shadow-raised transition-colors hover:bg-brand-deep focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 sm:bottom-6 sm:right-6"
    >
      <MessageCircle className="h-5 w-5" aria-hidden />
      <span className="hidden sm:inline">Need help?</span>
      <span className="sr-only sm:hidden">Need help on WhatsApp</span>
    </a>
  );
}
