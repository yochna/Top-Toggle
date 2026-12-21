"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";

/**
 * Renders the public site header/footer around the page, but NOT inside the
 * operator console (/admin), which has its own navigation. Without this the
 * admin area showed two stacked headers.
 */
export default function SiteChrome({
  header,
  footer,
  children,
}: {
  header: React.ReactNode;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname() || "";
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const isPro = pathname === "/pro" || pathname.startsWith("/pro/");

  const waNumber = dispatchWhatsAppNumber();
  const showWhatsApp = !!waNumber && !isAdmin && !isPro;

  return (
    <>
      {!isAdmin && !isPro && header}
      <main className="flex-1">{children}</main>
      {!isAdmin && !isPro && footer}

      {showWhatsApp && (
        <a
          href={waMeLink(waNumber, "Hi Tap & Toggle, I need help with a plumbing/electrical issue.")}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat with Tap & Toggle dispatch on WhatsApp"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-[#25D366] hover:bg-[#1ebe5b] text-white shadow-lift pl-4 pr-5 py-3 text-sm font-bold transition-all duration-200 hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#25D366]"
        >
          <MessageCircle className="w-5 h-5" />
          <span className="hidden sm:inline">WhatsApp us</span>
        </a>
      )}
    </>
  );
}
