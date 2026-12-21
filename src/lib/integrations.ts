import "server-only";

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
    name: "Online payments",
    configured: false,
    note: "Pending. Pros and staff record cash/UPI payments with numbered receipts. No online payment is taken or simulated.",
  },
  {
    name: "WhatsApp support chat (click-to-chat)",
    configured: Boolean(process.env.NEXT_PUBLIC_DISPATCH_WHATSAPP),
    note: "NEXT_PUBLIC_DISPATCH_WHATSAPP opens a free wa.me chat with the dedicated business number. No number is shown until configured.",
  },
  {
    name: "Automated WhatsApp job updates",
    configured: false,
    note: "Pending. Needs the official WhatsApp Business Platform; in-app notifications always work.",
  },
];
