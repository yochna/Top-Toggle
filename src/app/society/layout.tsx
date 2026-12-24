import type { Metadata } from "next";
import { requireSocietyAdmin } from "@/lib/auth/context";
import { shellUserFor } from "@/lib/auth/shell-user";
import { MobileShell } from "@/components/shell/mobile-shell";
import { unreadCount } from "@/lib/notifications";

export const metadata: Metadata = { title: { default: "Society admin", template: "%s · Tap & Toggle society" } };
export const dynamic = "force-dynamic";

export default async function SocietyLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireSocietyAdmin();
  return (
    <MobileShell
      wide
      title={ctx.societies.length === 1 ? ctx.societies[0].name : "Your societies"}
      subtitle="Society admin"
      user={shellUserFor(ctx, "society")}
      tabs={[
        { href: "/society", label: "Pros", icon: "users" },
        { href: "/society/activity", label: "Activity", icon: "history" },
        { href: "/society/notifications", label: "Alerts", icon: "bell", badge: unreadCount("/society") },
      ]}
    >
      {children}
    </MobileShell>
  );
}
