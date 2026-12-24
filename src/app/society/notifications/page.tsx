import { requireSocietyAdmin } from "@/lib/auth/context";
import { getNotifications } from "@/lib/notifications";
import { PhoneAlertsPrompt } from "@/components/notifications/phone-alerts";
import { NotificationList } from "@/components/notifications/notification-list";

export const metadata = { title: "Alerts" };

export default async function SocietyAlerts() {
  await requireSocietyAdmin();
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Alerts</h1>
      <PhoneAlertsPrompt text="Get a notification when a Pro applies to your society." />
      <NotificationList rows={await getNotifications(100, "/society")} />
    </div>
  );
}
