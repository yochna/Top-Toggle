const origin = (u) => { try { return new URL(u).origin; } catch { return ""; } };
const supabase = origin(process.env.NEXT_PUBLIC_SUPABASE_URL);
const tiles = origin((process.env.NEXT_PUBLIC_MAP_TILE_URL || "").replace("{s}", "a")).replace("://a.", "://*.");
const dev = process.env.NODE_ENV === "development";

/**
 * 'unsafe-inline' stays for scripts because Next.js writes its page data as
 * inline scripts; nonces would switch off caching of the public pages. The rest
 * still stops foreign scripts, frames, form targets and data being sent away.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} https://checkout.razorpay.com`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabase} ${tiles} https://*.razorpay.com`,
  "font-src 'self' data:",
  `connect-src 'self' ${supabase} ${supabase.replace(/^http/, "ws")} https://*.razorpay.com${dev ? " ws:" : ""}`,
  "frame-src https://api.razorpay.com https://checkout.razorpay.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].map((d) => d.replace(/\s+/g, " ").trim()).join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "geolocation=(self), camera=(self), microphone=(self), payment=(self \"https://api.razorpay.com\" \"https://checkout.razorpay.com\"), usb=()" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // No page uses next/image. Turning the optimizer off closes /_next/image, the
  // target of several published Next.js 14 advisories.
  images: { unoptimized: true },
  experimental: {
    // Going back to a tab within 20 seconds shows it at once. Actions and
    // router.refresh() still clear this, so a change is never hidden.
    staleTimes: { dynamic: 20 },
    cpus: 1,
    workerThreads: false,
  },
  // Addresses from the previous version of the site (bookmarks, SMS/WhatsApp
  // links). Old job and invoice IDs don't exist here, so send people to their
  // job list after sign-in.
  async redirects() {
    return [
      { source: "/track/:id*", destination: "/app/jobs", permanent: false },
      { source: "/invoice/:id*", destination: "/app/jobs", permanent: false },
      { source: "/pro/login", destination: "/login?next=/pro", permanent: false },
      { source: "/admin/login", destination: "/login?next=/admin", permanent: false },
      { source: "/admin/reset-password", destination: "/reset-password", permanent: false },
      { source: "/society-partner", destination: "/", permanent: false },
    ];
  },
};

export default nextConfig;
