import type { Metadata } from "next";
import { requireCustomer } from "@/lib/auth/context";
import { shellUserFor } from "@/lib/auth/shell-user";
import { MobileShell } from "@/components/shell/mobile-shell";
import { unreadCount } from "@/lib/notifications";

export const metadata: Metadata = { title: { default: "Home", template: "%s · Tap & Toggle" } };
export const dynamic = "force-dynamic";

export default async function CustomerLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCustomer();
  const count = await unreadCount();
  return (
    <MobileShell
      title="Tap & Toggle"
      user={shellUserFor(ctx, "customer", "/app/account")}
      tabs={[
        { href: "/app", label: "Home", icon: "home" },
        { href: "/app/jobs", label: "My jobs", icon: "clipboard" },
        { href: "/app/book", label: "What needs repair?", icon: "plus", primary: true },
        { href: "/app/notifications", label: "Alerts", icon: "bell", badge: count },
        { href: "/app/account", label: "Account", icon: "user" },
      ]}
    >
      {children}
    </MobileShell>
  );
}
