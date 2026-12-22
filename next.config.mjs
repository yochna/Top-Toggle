/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // No page uses next/image. Turning the optimizer off closes /_next/image, the
  // target of several published Next.js 14 advisories.
  images: { unoptimized: true },
  experimental: {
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
