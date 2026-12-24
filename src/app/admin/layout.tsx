import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/context";
import { shellUserFor } from "@/lib/auth/shell-user";
import { unreadCount } from "@/lib/notifications";
import { getPublicSettings } from "@/lib/customer";
import { AdminShell, type NavGroup, type NavItem } from "@/components/shell/admin-shell";

export const metadata: Metadata = { title: { default: "Console", template: "%s · Tap & Toggle console" } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const [ctx, settings] = await Promise.all([requireStaff(), getPublicSettings()]);
  const unread = unreadCount("/admin");
  const can = ctx.can;
  const pick = (...items: (NavItem | false)[]) => items.filter(Boolean) as NavItem[];
  const groups: NavGroup[] = [
    { items: pick({ href: "/admin", label: "Dashboard", icon: "dashboard" }, { href: "/admin/notifications", label: "Notifications", icon: "bell", badge: unread }) },
    {
      label: "Operations",
      items: pick(
        can("bookings.view_all") && { href: "/admin/jobs", label: "Jobs", icon: "clipboard" },
        can("pros.view") && { href: "/admin/pros", label: "Pros", icon: "user-cog" },
        can("societies.manage") && { href: "/admin/societies", label: "Societies", icon: "building" },
        can("bookings.view_all") && { href: "/admin/capacity", label: "Time slots", icon: "calendar-clock" },
        can("customers.view") && { href: "/admin/customers", label: "Customers", icon: "users" },
        can("complaints.view") && { href: "/admin/complaints", label: "Complaints", icon: "complaint" },
        can("complaints.view") && { href: "/admin/feedback", label: "Feedback", icon: "star" },
        can("payments.view") && { href: "/admin/payments", label: "Payments", icon: "receipt" },
        can("visit_fees.manage") && { href: "/admin/payouts", label: "Payouts to Pros", icon: "wallet" },
        can("visit_fees.manage") && { href: "/admin/visit-charges", label: "Visit charges", icon: "badge-indian-rupee" },
        can("support.chat") && { href: "/admin/whatsapp", label: "WhatsApp", icon: "inbox" },
        can("reports.view") && { href: "/admin/insights", label: "AI insights", icon: "sparkles" },
        can("reports.view") && { href: "/admin/reports", label: "Reports", icon: "bar-chart" },
      ),
    },
    {
      label: "Setup",
      items: pick(
        (can("services.manage") || can("pricing.manage")) && { href: "/admin/services", label: "Services & pricing", icon: "wrench" },
        can("areas.manage") && { href: "/admin/areas", label: "Service areas", icon: "map-pin" },
        can("settings.manage") && { href: "/admin/settings", label: "Settings", icon: "settings" },
        can("staff.manage") && { href: "/admin/team", label: "Team & roles", icon: "shield" },
        can("audit.view") && { href: "/admin/audit", label: "Audit log", icon: "scroll" },
      ),
    },
  ];
  return (
    <AdminShell groups={groups.filter((g) => g.items.length)} user={shellUserFor(ctx, "admin")} contextLabel={settings.businessName} contextSub="Operations console">
      {children}
    </AdminShell>
  );
}
