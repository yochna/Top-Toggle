import { requirePro } from "@/lib/auth/context";
import { getNotifications } from "@/lib/notifications";
import { PhoneAlertsPrompt } from "@/components/notifications/phone-alerts";
import { NotificationList } from "@/components/notifications/notification-list";

export const metadata = { title: "Alerts" };

export default async function ProNotificationsPage() {
  await requirePro();
  const rows = await getNotifications(100, "/pro");
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Alerts</h1>
      <PhoneAlertsPrompt text="Get a notification when our team gives you a job or a payment is confirmed." />
      <NotificationList rows={rows} />
    </div>
  );
}
