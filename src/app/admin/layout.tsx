import type { Metadata } from "next";
import { requirePortal } from "@/lib/auth/context";
import { shellUserFor } from "@/lib/auth/shell-user";
import { unreadCount } from "@/lib/notifications";
import { AdminShell, type NavGroup, type NavItem } from "@/components/shell/admin-shell";

export const metadata: Metadata = { title: { default: "Society console", template: "%s · Society console" } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePortal("admin");
  const { can, membership } = session;
  const unread = await unreadCount(membership.society_id);

  const pick = (...items: (NavItem | false)[]) => items.filter(Boolean) as NavItem[];
  const groups: NavGroup[] = [
    { items: pick({ href: "/admin", label: "Dashboard", icon: "dashboard" }, { href: "/admin/notifications", label: "Notifications", icon: "bell", badge: unread }) },
    {
      label: "Operations",
      items: pick(
        can("bookings.view_all") && { href: "/admin/bookings", label: "Bookings", icon: "clipboard" },
        can("bookings.view_all") && { href: "/admin/appointments", label: "Appointments", icon: "calendar" },
        can("complaints.view") && { href: "/admin/complaints", label: "Complaints", icon: "complaint", soon: true },
        can("payments.view") && { href: "/admin/payments", label: "Payments", icon: "receipt", soon: true },
        can("reports.view") && { href: "/admin/reports", label: "Reports", icon: "bar-chart", soon: true },
      ),
    },
    {
      label: "Society",
      items: pick(
        (can("residents.view") || can("residents.manage")) && { href: "/admin/residents", label: "Residents", icon: "users" },
        can("structure.manage") && { href: "/admin/buildings", label: "Buildings", icon: "building" },
        can("technicians.view") && { href: "/admin/technicians", label: "Technicians", icon: "user-cog" },
        can("vendors.manage") && { href: "/admin/vendors", label: "Vendors", icon: "store" },
      ),
    },
    {
      label: "Configuration",
      items: pick(
        can("services.manage") && { href: "/admin/services", label: "Services", icon: "wrench" },
        can("pricing.manage") && { href: "/admin/pricing", label: "Pricing", icon: "tags" },
        (can("society.manage") || can("roles.manage")) && { href: "/admin/settings", label: "Settings", icon: "settings" },
        can("audit.view") && { href: "/admin/audit", label: "Audit log", icon: "scroll", soon: true },
      ),
    },
  ];
  const visibleGroups = groups.filter((g) => g.items.length > 0);

  return (
    <AdminShell groups={visibleGroups} user={shellUserFor(session, "admin")} contextLabel={membership.society_name} contextSub={`Code ${membership.society_code}`}>
      {membership.society_status === "onboarding" && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          This society is still onboarding. Set up towers, residents, technicians and services, then ask the platform team to activate it.
        </div>
      )}
      {children}
    </AdminShell>
  );
}
