"use client";

import { useEffect, useRef, useState } from "react";
import { useMotionValueEvent, useScroll } from "framer-motion";
import { HeroDemo } from "@/components/marketing/hero-demo";
import { cn } from "@/lib/utils";

/** Which stage of the example job goes with each step. */
const STAGE = [0, 2, 3, 4];

/**
 * The steps, with the example job beside them. On a wide screen the section
 * stays in place while you scroll through it, and each step opens in turn; a
 * click jumps to one. On a phone every step is open and the example plays by itself.
 */
export function HowItWorks({ steps, heading, action }: { steps: { title: string; body: string }[]; heading: React.ReactNode; action: React.ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(min-width: 1024px) and (min-height: 680px)");
    const set = () => setWide(q.matches);
    set();
    q.addEventListener("change", set);
    return () => q.removeEventListener("change", set);
  }, []);
  const { scrollYProgress } = useScroll({ target: track, offset: ["start start", "end end"] });
  useMotionValueEvent(scrollYProgress, "change", (v) => setAt(Math.min(steps.length - 1, Math.max(0, Math.floor(v * steps.length)))));

  function go(i: number) {
    const el = track.current;
    if (!el) return;
    const room = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY + ((i + 0.5) / steps.length) * room });
  }

  return (
    <div ref={track} className="[@media(min-width:1024px)_and_(min-height:680px)]:h-[260vh]">
      <div className="mx-auto grid max-w-[1240px] items-center gap-12 px-5 py-16 md:py-24 lg:grid-cols-[1.1fr_1fr] lg:gap-20 lg:px-8 [@media(min-width:1024px)_and_(min-height:680px)]:sticky [@media(min-width:1024px)_and_(min-height:680px)]:top-0 [@media(min-width:1024px)_and_(min-height:680px)]:h-dvh [@media(min-width:1024px)_and_(min-height:680px)]:pb-0 [@media(min-width:1024px)_and_(min-height:680px)]:pt-[72px]">
        <div>
          {heading}
          <ol className="mt-8 space-y-3">
            {steps.map((s, i) => {
              const on = !wide || i === at;
              const mark = <span aria-hidden className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg font-extrabold transition-colors duration-300", wide && i === at ? "bg-brand-leaf text-brand-forest" : wide && i > at ? "bg-brand-mint text-brand-deep" : "bg-brand-deep text-white")}>{i + 1}</span>;
              const title = <span className="text-xl font-extrabold leading-tight tracking-[-0.03em]">{s.title}</span>;
              return (
                <li key={s.title} className={cn("rounded-[1.5rem] transition-[background-color,box-shadow,color] duration-300", wide && i === at ? "bg-brand-deep text-white shadow-lift" : "bg-white/80")}>
                  <h3 className={cn("font-normal", wide && i === at && "text-white")}>
                    {wide
                      ? <button type="button" onClick={() => go(i)} aria-expanded={on} className="flex w-full items-center gap-4 rounded-[1.5rem] p-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{mark}{title}</button>
                      : <span className="flex items-center gap-4 p-3.5 pb-1">{mark}{title}</span>}
                  </h3>
                  <div className={cn("grid transition-[grid-template-rows,visibility] duration-500 ease-[cubic-bezier(.16,1,.3,1)]", on ? "visible grid-rows-[1fr]" : "invisible grid-rows-[0fr]")}>
                    <p className={cn("overflow-hidden pl-[4.6rem] pr-5 leading-relaxed", wide ? "text-white/80" : "text-brand-muted")}><span className="block max-w-[46ch] pb-4">{s.body}</span></p>
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="mt-8">{action}</div>
        </div>
        <HeroDemo stage={wide ? STAGE[at] : undefined} />
      </div>
    </div>
  );
}
