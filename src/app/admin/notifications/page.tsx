import { requireStaff } from "@/lib/auth/context";
import { getNotifications } from "@/lib/notifications";
import { NotificationList } from "@/components/notifications/notification-list";
import { PageHeader } from "@/components/ui/misc";

export const metadata = { title: "Notifications" };

export default async function AdminNotifications() {
  await requireStaff();
  const rows = await getNotifications(200, "/admin");
  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader title="Notifications" />
      <NotificationList rows={rows} />
    </div>
  );
}
