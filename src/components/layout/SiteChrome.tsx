"use client";

import React from "react";
import { usePathname } from "next/navigation";

/**
 * Renders the public site header/footer around the page, but NOT inside the
 * operator console (/admin), which has its own navigation.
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

  return (
    <>
      {!isAdmin && header}
      <main className="flex-1">{children}</main>
      {!isAdmin && footer}
    </>
  );
}
