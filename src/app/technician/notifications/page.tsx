import { requirePortal } from "@/lib/auth/context";
import { getNotifications } from "@/lib/notifications";
import { NotificationList } from "@/components/notifications/notification-list";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const { membership } = await requirePortal("technician");
  const rows = await getNotifications(membership.society_id);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Notifications</h1>
      <NotificationList rows={rows} />
    </div>
  );
}
