import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/auth/context";
import { shellUserForContext } from "@/lib/auth/shell-user";
import { AdminShell } from "@/components/shell/admin-shell";

export const metadata: Metadata = { title: { default: "Platform", template: "%s · Platform" } };
export const dynamic = "force-dynamic";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePlatformAdmin();
  return (
    <AdminShell
      user={shellUserForContext(ctx)}
      contextLabel="Platform administration"
      contextSub="Tap & Toggle"
      groups={[
        {
          items: [
            { href: "/platform", label: "Overview", icon: "dashboard" },
            { href: "/platform/societies", label: "Societies", icon: "building" },
            { href: "/platform/subscriptions", label: "Subscriptions", icon: "badge-indian-rupee", soon: true },
            { href: "/platform/users", label: "Platform admins", icon: "shield", soon: true },
            { href: "/platform/analytics", label: "Analytics", icon: "bar-chart", soon: true },
            { href: "/platform/settings", label: "Settings", icon: "settings", soon: true },
          ],
        },
      ]}
    >
      {children}
    </AdminShell>
  );
}
