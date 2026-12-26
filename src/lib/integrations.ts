import "server-only";
import { publicEnv } from "@/lib/env";
import { geminiConfigured } from "@/lib/help/gemini";
import { aiConfigured } from "@/lib/whatsapp/assistant";
import { thanksTemplate } from "@/lib/whatsapp/thanks";
import { whatsappConfig } from "@/lib/whatsapp/service";
import { paymentsConfig } from "@/lib/payments/service";

const pay = paymentsConfig();
/** The free AI can put the admin insights into words. */
export const helpAiConfigured = geminiConfigured();

/** What is and isn't wired up. Derived from server env; never exposes values. */
type Integration = { name: string; configured: boolean; note: string; test?: "razorpay" | "whatsapp" | "ai" | "gemini"; missing?: string[]; webhook?: string };
const missing = (...keys: string[]) => keys.filter((k) => !process.env[k]?.trim());
const appUrl = publicEnv.appUrl();
const testKeysIgnored = !pay && process.env.RAZORPAY_KEY_ID?.trim().startsWith("rzp_test_") && process.env.VERCEL_ENV === "production";
export const INTEGRATIONS: Integration[] = [
  {
    name: "Scheduled worker (CRON_SECRET)",
    configured: Boolean(process.env.CRON_SECRET),
    note: "Runs /api/cron/notifications: alerts staff about requests nobody has approved, sends thank-you messages, retries emails and phone alerts that did not go out. Most go out right after the action that raised them.",
  },
  {
    name: "Email notifications (Resend)",
    configured: Boolean(process.env.RESEND_API_KEY && process.env.NOTIFICATIONS_FROM_EMAIL),
    note: "Without RESEND_API_KEY and NOTIFICATIONS_FROM_EMAIL, emails are recorded as not sent. In-app alerts always work. An email goes out only if the alert was not read in the app or shown on a phone within 10 minutes, and at most 80 a day (EMAIL_DAILY_LIMIT).",
  },
  {
    name: "Map tiles",
    configured: Boolean(process.env.NEXT_PUBLIC_MAP_TILE_URL),
    note: "NEXT_PUBLIC_MAP_TILE_URL. Without it, maps are hidden and addresses are matched by pincode.",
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
    note: testKeysIgnored
      ? "Test keys are ignored on the live site. For a trial before launch, also set RAZORPAY_ALLOW_TEST_MODE to true."
      : "Customers pay by card, UPI or netbanking after the work. Without it, only cash and UPI recorded by the Pro.",
    test: "razorpay",
    missing: missing("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"),
    webhook: `${appUrl}/api/webhooks/razorpay`,
  },
  {
    name: "WhatsApp support chat (click-to-chat)",
    configured: Boolean(process.env.NEXT_PUBLIC_DISPATCH_WHATSAPP),
    note: "NEXT_PUBLIC_DISPATCH_WHATSAPP opens a free wa.me chat with the dedicated business number. No number is shown until configured.",
  },
  {
    name: "WhatsApp assistant (Business Platform)",
    configured: whatsappConfig() !== null,
    note: "Answers customers who message first; it never starts a chat.",
    test: "whatsapp",
    missing: missing("WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_API_VERSION"),
    webhook: `${appUrl}/api/webhooks/whatsapp`,
  },
  {
    name: "WhatsApp thank-you after a finished job",
    configured: thanksTemplate() !== null,
    note: "Sent once, only to customers who connected WhatsApp. Needs an approved message template in Meta, with the text in docs/DEPLOY.md.",
    missing: missing("WHATSAPP_TEMPLATE_SERVICE_THANKS"),
  },
  {
    name: "Website help chat: free AI answers (Gemini)",
    configured: geminiConfigured(),
    note: "Without it, or when the free daily limit is used up, the chat gives its built-in answers. Not used if the paid AI key below is set.",
    test: "gemini",
    missing: missing("GEMINI_API_KEY"),
  },
  {
    name: "WhatsApp assistant: AI replies (paid, Anthropic)",
    configured: aiConfigured(),
    note: "Also answers the website chat. Without it, WhatsApp uses a fixed menu and hands over to staff.",
    test: "ai",
    missing: missing("ANTHROPIC_API_KEY", "WHATSAPP_AI_MODEL"),
  },
];
