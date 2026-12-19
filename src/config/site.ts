/**
 * Tap & Toggle - Central Site Configuration
 */

export const SITE_CONFIG = {
  name: "Tap & Toggle",
  APP_URL: (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    "https://top-toggle.vercel.app"
  ).replace(/\/$/, ""),
  tagline: "Your building's plumber & electrician - one tap away.",
  description:
    "NIBM's own, gate-cleared plumbers & electricians. Free upfront estimate, one consolidated bill, and a 7-day workmanship rework guarantee.",
  serviceArea: "NIBM, Nyati, Sus & Phase 1-2, Pune",
  platformModel: {
    role: "Professional Service Facilitation Platform",
    technicianStatus: "Independent, Vetted Trade Technicians",
    disclaimer:
      "Tap & Toggle operates as a technology and service booking facilitation platform connecting residential societies with independent, verified trade technicians. Physical plumbing and electrical repairs are performed directly by independent service professionals under platform quality standards. Tap & Toggle coordinates upfront estimates, gate clearance, and a 7-day labor rework guarantee, but does not assume direct or vicarious liability for physical execution or pre-existing infrastructure flaws.",
  },
  trustBadges: [
    { title: "Same-day in NIBM", description: "Fast, local response in your neighborhood" },
    { title: "Upfront pricing", description: "Clear rates & free upfront estimates" },
    { title: "7-day warranty", description: "Free rework if the same repair fails within 7 days" },
    { title: "Vetted local pros", description: "ID-verified plumbers and electricians on bench" },
    { title: "No advance for repairs", description: "Pay the repair bill only after the job is done and approved" },
  ],
  dpdpConsent: {
    version: "v2.0-2026",
    text: "I understand that Tap & Toggle is a professional service facilitation platform connecting me with independent, vetted trade technicians who perform the on-site work. I agree to the Terms of Service & Privacy Policy, and consent to service communication (SMS/call) under the DPDP Act 2023.",
  },
  payments: {
    // Set NEXT_PUBLIC_PLATFORM_UPI_ID in Vercel to your real business UPI ID.
    upiId: process.env.NEXT_PUBLIC_PLATFORM_UPI_ID || "tapandtoggle@icici",
    merchantName: "Tap & Toggle Services",
    platformFeePerJob: 50, // ₹50 booking fee once a technician accepts — mirrors src/lib/jobs/fees.ts
    razorpayEnabled: false,
  },
} as const;

export type SiteConfig = typeof SITE_CONFIG;
