"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Camera, CircleCheckBig, DoorOpen, PlayCircle, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const SEEN = "tt-tour-seen";
const ICONS = [Camera, ShieldCheck, DoorOpen, CircleCheckBig];

/** A short tour of how a booking goes. Opens by itself on the first visit only; the button opens it again. */
export function AppTour({ steps }: { steps: { title: string; body: string }[] }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  useEffect(() => {
    // A link to a part of the page is somebody looking for that part.
    if (window.location.hash) return;
    try {
      if (localStorage.getItem(SEEN)) return;
    } catch {
      return; // can't remember it, so don't show it on every visit
    }
    const t = setTimeout(() => {
      // Not on top of something they already started.
      if (window.scrollY > 200 || document.querySelector('[role="dialog"]') || document.activeElement?.matches("input, textarea")) return;
      setOpen(true);
    }, 1200);
    return () => clearTimeout(t);
  }, []);
  const change = (on: boolean) => {
    setOpen(on);
    if (on) return setAt(0);
    try { localStorage.setItem(SEEN, "1"); } catch { /* private browsing */ }
  };
  const step = steps[at], Icon = ICONS[at] ?? CircleCheckBig, last = at === steps.length - 1;
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild><Button variant="ghost" className="-ml-4 text-brand-deep"><PlayCircle />App Tour</Button></DialogTrigger>
      <DialogContent className="gap-5 p-6 sm:max-w-md">
        <div className="flex gap-1.5 pr-10" aria-hidden>{steps.map((s, i) => <span key={s.title} className={cn("h-1.5 flex-1 rounded-full", i <= at ? "bg-primary" : "bg-border")} />)}</div>
        <span aria-hidden className="flex h-32 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-mint to-[#c4e6d5] text-brand-deep"><Icon className="h-14 w-14" strokeWidth={1.6} /></span>
        <div className="min-h-36" aria-live="polite">
          <p className="text-sm text-muted-foreground">Step {at + 1} of {steps.length}</p>
          <DialogTitle className="mt-1 text-xl font-extrabold tracking-[-0.02em]">{step.title}</DialogTitle>
          <DialogDescription className="mt-2 text-base">{step.body}</DialogDescription>
        </div>
        <div className="flex gap-2">
          {at > 0 ? <Button variant="outline" onClick={() => setAt(at - 1)}>Back</Button> : <DialogClose asChild><Button variant="outline">Skip</Button></DialogClose>}
          {last ? <Button asChild className="flex-1"><Link href="/app/book" onClick={() => change(false)}>Book a repair</Link></Button> : <Button className="flex-1" onClick={() => setAt(at + 1)}>Next</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
