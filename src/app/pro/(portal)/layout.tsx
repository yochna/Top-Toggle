import type { Metadata } from "next";
import { requirePro } from "@/lib/auth/context";
import { shellUserFor } from "@/lib/auth/shell-user";
import { MobileShell } from "@/components/shell/mobile-shell";
import { unreadCount } from "@/lib/notifications";

export const metadata: Metadata = { title: { default: "Pro", template: "%s · Tap & Toggle Pro" } };
export const dynamic = "force-dynamic";

export default async function ProLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePro();
  const count = unreadCount("/pro");
  const approved = ctx.pro.status === "approved";
  return (
    <MobileShell
      title="Tap & Toggle Pro"
      subtitle={approved ? (ctx.pro.availability === "available" ? "On duty" : "Off duty") : undefined}
      user={shellUserFor(ctx, "pro", "/pro/profile")}
      tabs={[
        { href: "/pro", label: "Home", icon: "home" },
        { href: "/pro/jobs", label: "My jobs", icon: "clipboard" },
        { href: "/pro/pool", label: "Open jobs", icon: "inbox", primary: true },
        { href: "/pro/notifications", label: "Alerts", icon: "bell", badge: count },
        { href: "/pro/profile", label: "Profile", icon: "user" },
      ]}
    >
      {children}
    </MobileShell>
  );
}
