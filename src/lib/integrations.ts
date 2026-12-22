import "server-only";
import { aiConfigured } from "@/lib/whatsapp/assistant";
import { whatsappConfig } from "@/lib/whatsapp/service";
import { paymentsConfig } from "@/lib/payments/service";

const pay = paymentsConfig();

/** What is and isn't wired up. Derived from server env; never exposes values. */
export const INTEGRATIONS: { name: string; configured: boolean; note: string }[] = [
  {
    name: "Scheduled worker (CRON_SECRET)",
    configured: Boolean(process.env.CRON_SECRET),
    note: "Runs /api/cron/notifications: alerts staff about unclaimed jobs, opens expired revisit offers, sends queued emails. Without it, none of these run.",
  },
  {
    name: "Email notifications (Resend)",
    configured: Boolean(process.env.RESEND_API_KEY && process.env.NOTIFICATIONS_FROM_EMAIL),
    note: "Without RESEND_API_KEY and NOTIFICATIONS_FROM_EMAIL, emails are recorded as not sent. In-app alerts always work.",
  },
  {
    name: "Map tiles",
    configured: Boolean(process.env.NEXT_PUBLIC_MAP_TILE_URL),
    note: "NEXT_PUBLIC_MAP_TILE_URL. Without it, maps are hidden and matching uses pincodes plus phone GPS where given.",
  },
  {
    name: "Address lookup from a map pin (reverse geocoding)",
    configured: false,
    note: "Pending. Customers type their address; the pin only stores coordinates.",
  },
  {
    name: "Phone OTP sign-in (SMS)",
    configured: false,
    note: "Set up an SMS provider in Supabase Authentication. Status can't be detected from here; email sign-in works without it.",
  },
  {
    name: pay?.mode === "test" ? "Online payments (Razorpay, TEST mode)" : "Online payments (Razorpay)",
    configured: Boolean(pay?.webhookSecret),
    note: "RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET. Without them only cash and UPI payments are recorded. Test keys are ignored on the production site.",
  },
  {
    name: "WhatsApp support chat (click-to-chat)",
    configured: Boolean(process.env.NEXT_PUBLIC_DISPATCH_WHATSAPP),
    note: "NEXT_PUBLIC_DISPATCH_WHATSAPP opens a free wa.me chat with the dedicated business number. No number is shown until configured.",
  },
  {
    name: "WhatsApp assistant (Business Platform)",
    configured: whatsappConfig() !== null,
    note: "WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN, WHATSAPP_API_VERSION. Answers customers who message first; it never starts a chat.",
  },
  {
    name: "WhatsApp assistant: AI replies",
    configured: aiConfigured(),
    note: "ANTHROPIC_API_KEY and WHATSAPP_AI_MODEL. Without them the assistant answers with a fixed menu and hands over to staff.",
  },
];
