import { requirePortal } from "@/lib/auth/context";
import { emailEnabled } from "@/lib/notifications";
import { EmailPreference } from "@/components/notifications/email-preference";
import { getMyTechnician } from "@/lib/technician-jobs";

export const metadata = { title: "Profile" };

export default async function TechnicianProfile() {
  const { ctx, membership } = await requirePortal("technician");
  const emailOn = await emailEnabled(ctx.userId);
  const tech = await getMyTechnician(membership.society_id, membership.member_id);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Profile</h1>
      <dl className="divide-y rounded-2xl border bg-card text-sm">
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 text-muted-foreground">Name</dt><dd>{tech?.full_name ?? ctx.profile?.full_name ?? "—"}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 text-muted-foreground">Phone</dt><dd>{tech?.phone ?? ctx.phone ?? "—"}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 text-muted-foreground">Email</dt><dd>{ctx.email ?? "—"}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 text-muted-foreground">Society</dt><dd>{membership.society_name}</dd></div>
      </dl>
      <EmailPreference enabled={emailOn} hasEmail={!!ctx.email} />
      <p className="text-xs text-muted-foreground">To change your phone number or skills, contact your society office.</p>
    </div>
  );
}
