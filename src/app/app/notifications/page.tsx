import { requireCustomer } from "@/lib/auth/context";
import { getNotifications } from "@/lib/notifications";
import { PhoneAlertsPrompt } from "@/components/notifications/phone-alerts";
import { NotificationList } from "@/components/notifications/notification-list";

export const metadata = { title: "Alerts" };

export default async function NotificationsPage() {
  await requireCustomer();
  const rows = await getNotifications(100, "/app");
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Alerts</h1>
      <PhoneAlertsPrompt text="Get these on your phone even when the app is closed." />
      <NotificationList rows={rows} />
    </div>
  );
}
