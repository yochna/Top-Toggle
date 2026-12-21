import type { Metadata } from "next";
import { requirePortal } from "@/lib/auth/context";
import { shellUserFor } from "@/lib/auth/shell-user";
import { MobileShell } from "@/components/shell/mobile-shell";

export const metadata: Metadata = { title: { default: "Today", template: "%s · Technician" } };
export const dynamic = "force-dynamic";

export default async function TechnicianLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePortal("technician");
  return (
    <MobileShell
      title="Technician"
      subtitle={session.membership.society_name}
      user={shellUserFor(session, "technician", "/technician/profile")}
      tabs={[
        { href: "/technician", label: "Today", icon: "home" },
        { href: "/technician/jobs", label: "Jobs", icon: "briefcase" },
        { href: "/technician/availability", label: "Availability", icon: "calendar-clock" },
        { href: "/technician/profile", label: "Profile", icon: "user" },
      ]}
    >
      {children}
    </MobileShell>
  );
}
