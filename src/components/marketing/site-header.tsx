"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Building2, Menu } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const LINKS = [["Services", "/#services"], ["Our Pros", "/#trust"], ["How it works", "/#how"], ["For Pros", "/#pros"], ["Questions", "/#faq"], ["Feedback", "/#feedback"]] as const;

export function SiteHeader() {
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    const on = () => setMoved(window.scrollY > 12);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className={cn("sticky top-0 z-40 transition-[background-color,box-shadow] duration-300", moved ? "bg-brand-bg/90 shadow-[0_1px_0_rgba(16,29,54,.08)] backdrop-blur-md" : "bg-transparent")}>
      <div className="mx-auto flex h-[72px] max-w-[1240px] items-center gap-6 px-5 lg:px-8">
        <Link href="/" aria-label="Tap & Toggle home" className="flex shrink-0 whitespace-nowrap"><Logo /></Link>
        <nav className="ml-4 hidden items-center xl:flex" aria-label="Main">
          {LINKS.map(([t, h]) => <Link key={h} href={h} className="whitespace-nowrap rounded-full px-3 py-2 text-[15px] font-medium text-brand-navy/80 transition-colors hover:bg-white/70 hover:text-brand-navy">{t}</Link>)}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Button asChild variant="outline" className="hidden md:inline-flex"><Link href="/society"><Building2 />Society Admin Login</Link></Button>
          <Button asChild variant="outline" className="hidden sm:inline-flex"><Link href="/login">Sign in</Link></Button>
          <Button asChild className="hidden min-[400px]:inline-flex"><Link href="/app/book">Book a repair</Link></Button>
          <Dialog>
            <DialogTrigger className="rounded-full p-2.5 hover:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:hidden" aria-label="Open menu"><Menu className="h-5 w-5" /></DialogTrigger>
            <DialogContent side="right" className="max-w-[20rem] gap-8 p-6" aria-describedby={undefined}>
              <DialogTitle><Logo /></DialogTitle>
              <nav className="flex flex-col" aria-label="Menu">
                {LINKS.map(([t, h]) => <DialogClose key={h} asChild><Link href={h} className="border-b py-4 text-lg font-semibold">{t}</Link></DialogClose>)}
              </nav>
              <div className="grid gap-3">
                <Button asChild size="lg"><Link href="/app/book">Book a repair</Link></Button>
                <Button asChild size="lg" variant="outline"><Link href="/login">Sign in</Link></Button>
                <Button asChild size="lg" variant="ghost"><Link href="/society"><Building2 />Society Admin Login</Link></Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </header>
  );
}
