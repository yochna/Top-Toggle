import type { Metadata, Viewport } from "next";
import { Inter, Schibsted_Grotesk } from "next/font/google";
import { Toaster } from "sonner";
import { WhatsAppSupport } from "@/components/support/whatsapp-support";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
// Display face: a sturdy, slightly condensed grotesk with ink-trap detailing.
const display = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-display", weight: ["500", "600", "700", "800", "900"], display: "swap" });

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
  themeColor: "#16A36A",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${inter.variable} ${display.variable}`}>
      <body className="min-h-dvh font-sans">
        {children}
        <WhatsAppSupport />
        <Toaster position="top-center" richColors closeButton />
      </body>
    </html>
  );
}
