import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  const whatsapp = waMeLink(dispatchWhatsAppNumber(), "Hi Tap & Toggle, I need help with a booking.");
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-30 border-b border-transparent bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link href="/" aria-label="Tap & Toggle home"><Logo /></Link>
          <nav className="flex items-center gap-2">
            <Button asChild variant="ghost" className="hidden sm:inline-flex"><Link href="/#services">Rate card</Link></Button>
            <Button asChild variant="ghost" className="hidden md:inline-flex"><Link href="/#faq">Questions</Link></Button>
            <Button asChild variant="ghost" className="hidden sm:inline-flex"><Link href="/#pros">For Pros</Link></Button>
            <Button asChild variant="outline"><Link href="/login">Sign in</Link></Button>
          </nav>
        </div>
      </header>
      {children}
      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} Tap &amp; Toggle</span>
          <nav className="flex gap-5">
            <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
            <Link href="/terms" className="hover:text-foreground">Terms</Link>
            {whatsapp && (
              <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">WhatsApp</a>
            )}
          </nav>
        </div>
      </footer>
    </div>
  );
}
