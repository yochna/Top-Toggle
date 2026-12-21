import type { Metadata } from "next";
import { requirePortal } from "@/lib/auth/context";
import { shellUserFor } from "@/lib/auth/shell-user";
import { MobileShell } from "@/components/shell/mobile-shell";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: { default: "Home", template: "%s · Tap & Toggle" } };
export const dynamic = "force-dynamic";

export default async function ResidentLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePortal("resident");
  const { count } = await createClient()
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  return (
    <MobileShell
      title={session.membership.society_name}
      user={shellUserFor(session, "resident", "/app/profile")}
      tabs={[
        { href: "/app", label: "Home", icon: "home" },
        { href: "/app/my-requests", label: "My Requests", icon: "clipboard" },
        { href: "/app/notifications", label: "Alerts", icon: "bell", badge: count ?? 0 },
        { href: "/app/profile", label: "Profile", icon: "user" },
      ]}
    >
      {children}
    </MobileShell>
  );
}
