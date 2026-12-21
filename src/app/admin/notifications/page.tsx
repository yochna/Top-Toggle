import { requirePortal } from "@/lib/auth/context";
import { getNotifications } from "@/lib/notifications";
import { NotificationList } from "@/components/notifications/notification-list";
import { emailEnabled } from "@/lib/notifications";
import { EmailPreference } from "@/components/notifications/email-preference";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const { membership, ctx } = await requirePortal("admin");
  const emailOn = await emailEnabled(ctx.userId);
  const rows = await getNotifications(membership.society_id);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Notifications</h1>
      <div className="max-w-2xl space-y-4">
        <EmailPreference enabled={emailOn} hasEmail={!!ctx.email} />
        <NotificationList rows={rows} />
      </div>
    </div>
  );
}
