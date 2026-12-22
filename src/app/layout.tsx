import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "sonner";
import { WhatsAppSupport } from "@/components/support/whatsapp-support";
import "./globals.css";

// One variable family: weight and size carry the hierarchy.
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"),
  title: { default: "Tap & Toggle", template: "%s · Tap & Toggle" },
  description: "Tell us what needs repair, and a nearby Pro takes it. Track the visit, approve any extra work, pay for the work once it's done.",
  applicationName: "Tap & Toggle",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Tap & Toggle", statusBarStyle: "default" },
  icons: { icon: "/icons/icon.svg", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#0E7A57",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" data-scroll-behavior="smooth" className={jakarta.variable}>
      <body className="min-h-dvh font-sans">
        {children}
        <WhatsAppSupport />
        <Toaster position="top-center" richColors closeButton />
      </body>
    </html>
  );
}
