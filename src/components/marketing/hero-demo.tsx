"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { Check, Home, RotateCcw, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One example job, played once when it scrolls into view. A small area map
 * shows the Pro travelling to the home while the ticket below walks through
 * the same five stages a customer sees in the app. Everything here is labelled
 * as an example; nothing is live data.
 */
const STEPS = [
  { label: "Request sent", line: "You describe the problem, add a photo and pick a time." },
  { label: "Approved", line: "Our team approves it, and a society-approved Pro gets the job." },
  { label: "On the way", line: "The Pro sets off once your visit charge is confirmed." },
  { label: "Working", line: "You gave the arrival code at the door. Extra work needs your yes first." },
  { label: "Completed", line: "You checked the work and gave the completion code. Now rate the visit." },
];

// Route on the 360×200 map, from the Pro's base to the home.
const ROUTE = "M44 170 L44 118 Q44 104 58 104 L176 104 Q190 104 190 90 L190 58 Q190 44 204 44 L292 44";
const HOME = { x: 300, y: 44 };

/** With `stage` the page decides which stage shows; without it the job plays once by itself. */
export function HeroDemo({ stage }: { stage?: number }) {
  const [step, setStep] = useState(-1);
  const [t, setT] = useState(0); // 0..1 along the route
  const box = useRef<HTMLElement>(null);
  const seen = useInView(box, { once: true, amount: 0.4 });
  const path = useRef<SVGPathElement>(null);
  const timers = useRef<number[]>([]);
  const raf = useRef<number | null>(null);

  function clear() {
    timers.current.forEach((x) => window.clearTimeout(x));
    timers.current = [];
    if (raf.current) cancelAnimationFrame(raf.current);
  }

  function travel(ms: number) {
    if (raf.current) cancelAnimationFrame(raf.current);
    const start = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      setT(k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
      if (k < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }

  function play() {
    clear();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setStep(STEPS.length - 1);
      setT(1);
      return;
    }
    setStep(-1);
    setT(0);
    const at = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
    at(500, () => setStep(0));
    at(2000, () => setStep(1));
    at(3300, () => {
      setStep(2);
      travel(2200);
    });
    at(5900, () => setStep(3));
    at(7400, () => setStep(4));
  }

  useEffect(() => {
    if (stage === undefined) {
      if (seen) play();
      return clear;
    }
    clear();
    setStep(stage);
    if (stage < 2) setT(0);
    else if (stage > 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) setT(1);
    else travel(1600);
    return clear;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen, stage]);

  const pro = (() => {
    const p = path.current;
    if (!p) return { x: 44, y: 170 };
    const pt = p.getPointAtLength(p.getTotalLength() * t);
    return { x: pt.x, y: pt.y };
  })();
  const last = STEPS.length - 1;
  const done = (i: number) => i < step || (i === last && step === last);
  const current = STEPS[Math.max(step, 0)]!;

  return (
    <figure ref={box} className="relative mx-auto w-full max-w-[500px]">
      <div className="overflow-hidden rounded-[28px] border border-brand-charcoal/10 bg-white shadow-[0_30px_60px_-30px_rgba(10,79,57,.35)]">
        {/* Map */}
        <div className="relative">
          <svg viewBox="0 0 360 200" className="block h-auto w-full" role="img" aria-label="Map: the Pro travels from their base to the customer's home">
            <rect width="360" height="200" fill="#EEF7F1" />
            {/* blocks */}
            {[
              [6, 6, 30, 30], [52, 6, 130, 30], [198, 6, 152, 30],
              [6, 52, 30, 44], [52, 52, 60, 44], [122, 52, 60, 44], [198, 52, 70, 44], [284, 52, 70, 44],
              [6, 112, 30, 82], [52, 112, 130, 82], [198, 112, 70, 82], [284, 112, 70, 82],
            ].map(([x, y, w, h], i) => (
              <rect key={i} x={x} y={y} width={w} height={h} rx="7" fill="#DCEFE3" />
            ))}
            {/* streets */}
            <path d="M44 0 V200 M0 104 H360 M190 0 V200 M0 44 H360 M276 44 V200 M117 44 V104" stroke="#fff" strokeWidth="12" strokeLinecap="round" fill="none" />
            {/* route */}
            <path ref={path} d={ROUTE} fill="none" stroke="#0E7A57" strokeOpacity={step >= 1 ? 0.35 : 0} strokeWidth="4" strokeDasharray="2 8" strokeLinecap="round" className="transition-[stroke-opacity] duration-500" />
            <path d={ROUTE} fill="none" stroke="#0A4F39" strokeWidth="4" strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - t} />
          </svg>

          {/* Home pin */}
          <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${(HOME.x / 360) * 100}%`, top: `${(HOME.y / 200) * 100}%` }}>
            {step === 0 && <span aria-hidden className="absolute inset-0 animate-pulse-ring rounded-full bg-brand-green/40" />}
            <span className={cn("relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-white shadow-md transition-colors duration-500", step >= 4 ? "bg-brand-green text-white" : "bg-brand-charcoal text-white")}>
              {step >= 4 ? <Check className="h-4 w-4" strokeWidth={3} /> : step === 3 ? <Wrench className="h-4 w-4" /> : <Home className="h-4 w-4" />}
            </span>
          </div>

          {/* Pro marker */}
          <div
            className={cn("absolute -translate-x-1/2 -translate-y-1/2 transition-opacity duration-500", step >= 1 && step < 3 ? "opacity-100" : "opacity-0")}
            style={{ left: `${(pro.x / 360) * 100}%`, top: `${(pro.y / 200) * 100}%` }}
            aria-hidden
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-brand-deep text-[11px] font-semibold text-white shadow-md">RP</span>
          </div>

          <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium text-brand-muted shadow-sm">Example job</span>
          {stage === undefined && <button
            type="button"
            onClick={play}
            className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium text-brand-charcoal shadow-sm transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green"
          >
            <RotateCcw className="h-3 w-3" aria-hidden /> Replay
          </button>}
        </div>

        {/* Ticket */}
        <div className="border-t border-brand-charcoal/10 p-5 sm:p-6" aria-live={stage === undefined ? "polite" : "off"}>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-display text-lg font-semibold leading-snug text-brand-charcoal">Ceiling fan not spinning</p>
              <p className="text-sm text-brand-muted">Electrician in NIBM, Pune, 4 pm to 5 pm</p>
            </div>
            <span className="shrink-0 rounded-full bg-brand-mint px-2.5 py-1 text-xs font-semibold tabular-nums text-brand-deep">₹200</span>
          </div>

          <ol className="mt-5 flex items-center" aria-label="Job progress">
            {STEPS.map((s, i) => (
              <li key={s.label} className={cn("flex items-center", i < last && "flex-1")}>
                <span
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-500",
                    done(i) ? "border-brand-green bg-brand-green text-white" : i === step ? "border-brand-green bg-white" : "border-[#d7ddd7] bg-white",
                  )}
                  aria-current={i === step ? "step" : undefined}
                >
                  {done(i) ? <Check className="h-3 w-3" strokeWidth={3} aria-hidden /> : i === step ? <span className="h-1.5 w-1.5 rounded-full bg-brand-green" /> : null}
                  <span className="sr-only">{s.label}</span>
                </span>
                {i < last && (
                  <span className="mx-1 h-0.5 flex-1 rounded-full bg-[#e3e8e3]">
                    <span className={cn("block h-full rounded-full bg-brand-green transition-all duration-700", i < step ? "w-full" : "w-0")} />
                  </span>
                )}
              </li>
            ))}
          </ol>

          <div className="mt-4 min-h-[3.25rem]">
            <p key={step} className="animate-rise font-medium text-brand-charcoal">{step >= 0 ? current.label : "\u00a0"}</p>
            <p key={`l${step}`} className="animate-rise text-sm text-brand-muted [animation-delay:80ms]">{step >= 0 ? current.line : "\u00a0"}</p>
          </div>
        </div>
      </div>
    </figure>
  );
}
