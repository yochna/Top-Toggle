"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The hero's one orchestrated moment: a wall switch that flips on by itself
 * once, lights the room and walks an example job through the same five
 * steps a customer sees in the app. Tap the switch to replay.
 */
const STEPS = [
  { label: "Request sent", line: "Offered to well-rated electricians near NIBM in 5-minute windows" },
  { label: "Pro accepted", line: "The first to accept gets the job. You see their name and rating." },
  { label: "On the way", line: "Follow them on a map while they travel, if they share location" },
  { label: "Working", line: "Extra parts? You approve the estimate first." },
  { label: "Done", line: "Complete with a PIN, pay cash or UPI, then rate the visit." },
];

export function SwitchPanel() {
  const [on, setOn] = useState(false);
  const [step, setStep] = useState(-1);
  const timers = useRef<number[]>([]);

  function clear() {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  }

  function play() {
    clear();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setOn(true);
    if (reduce) {
      setStep(STEPS.length - 1);
      return;
    }
    setStep(-1);
    STEPS.forEach((_, i) => {
      timers.current.push(window.setTimeout(() => setStep(i), 650 + i * 1300));
    });
  }

  function toggle() {
    if (on) {
      clear();
      setOn(false);
      setStep(-1);
    } else play();
  }

  useEffect(() => {
    const t = window.setTimeout(play, 700);
    return () => {
      window.clearTimeout(t);
      clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = STEPS[Math.max(step, 0)]!;
  const last = STEPS.length - 1;
  const done = (i: number) => i < step || (i === last && step === last);

  return (
    <div
      className={cn(
        "relative isolate overflow-hidden rounded-[2rem] bg-brand-charcoal transition-colors duration-700",
        "min-h-[460px] sm:min-h-[520px]",
      )}
    >
      {/* The light: solid shapes spill from the top when the switch is on. */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 -z-10 overflow-hidden transition-opacity duration-1000 ease-out",
          on ? "opacity-100" : "opacity-0",
        )}
      >
        <div className="absolute -top-24 left-1/2 h-72 w-[28rem] -translate-x-1/2 rounded-full bg-brand-mint opacity-90" />
        <div className="absolute -top-10 left-1/2 h-56 w-80 -translate-x-1/2 rounded-full bg-brand-green/25" />
        <div className="absolute top-16 left-[18%] h-24 w-24 rotate-12 rounded-3xl bg-brand-lime/40" />
        <div className="absolute top-24 right-[14%] h-16 w-16 rounded-full bg-brand-mint/70" />
      </div>

      <div className="flex h-full flex-col items-center gap-8 px-6 pb-8 pt-10 sm:pt-12">
        {/* Switch plate */}
        <button
          type="button"
          onClick={toggle}
          aria-pressed={on}
          aria-label={on ? "Switch off and reset the example" : "Switch on to play the example"}
          className="group relative rounded-[1.6rem] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-green/60"
        >
          <span
            className={cn(
              "relative flex h-[168px] w-[132px] flex-col items-center justify-between rounded-[1.6rem] bg-brand-plate py-3",
              "shadow-[inset_0_-3px_0_rgba(32,43,41,.10),0_18px_40px_-12px_rgba(0,0,0,.55)]",
            )}
          >
            <span aria-hidden className="h-2 w-2 rounded-full bg-[#cfd6cf] shadow-[inset_0_1px_1px_rgba(0,0,0,.25)]" />
            {/* Rocker */}
            <span
              aria-hidden
              className="relative h-[96px] w-[64px] overflow-hidden rounded-[14px] bg-[#f4f6f3] shadow-[0_1px_0_rgba(255,255,255,.8)_inset,0_2px_6px_rgba(32,43,41,.18)]"
            >
              <span
                className={cn(
                  "absolute inset-x-0 h-1/2 transition-all duration-300 ease-spring",
                  on ? "top-0 bg-[#f4f6f3]" : "top-1/2 bg-[#e2e7e1]",
                )}
              />
              <span
                className={cn(
                  "absolute left-1/2 top-3 h-1.5 w-1.5 -translate-x-1/2 rounded-full transition-colors duration-300",
                  on ? "bg-brand-green shadow-[0_0_10px_2px_rgba(22,163,106,.8)]" : "bg-[#b9c1ba]",
                )}
              />
            </span>
            <span aria-hidden className="h-2 w-2 rounded-full bg-[#cfd6cf] shadow-[inset_0_1px_1px_rgba(0,0,0,.25)]" />
          </span>
          <span
            className={cn(
              "mt-3 block text-center text-sm font-medium transition-colors duration-500",
              "text-white/70",
            )}
          >
            {on ? "Tap to reset" : "Tap"}
          </span>
        </button>

        {/* Example job ticket */}
        <div
          className={cn(
            "w-full max-w-[360px] rounded-2xl bg-white p-5 text-brand-charcoal shadow-[0_24px_48px_-20px_rgba(23,107,67,.45)] transition-all duration-700",
            on ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0",
          )}
          aria-live="polite"
        >
          <p className="text-xs text-brand-muted">Example job</p>
          <p className="mt-1 font-display text-lg font-semibold leading-snug">Ceiling fan not spinning</p>
          <p className="text-sm text-brand-muted">Electrician · NIBM, Pune · 4–6 pm</p>

          <ol className="mt-4 flex items-center gap-1.5" aria-label="Job progress">
            {STEPS.map((s, i) => (
              <li key={s.label} className="flex flex-1 items-center gap-1.5">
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
                {i < STEPS.length - 1 && (
                  <span className="h-0.5 flex-1 rounded-full bg-[#e3e8e3]">
                    <span className={cn("block h-full rounded-full bg-brand-green transition-all duration-700", i < step ? "w-full" : "w-0")} />
                  </span>
                )}
              </li>
            ))}
          </ol>

          <div className="mt-4 min-h-[3.25rem]">
            <p key={step} className="animate-rise font-medium">{step >= 0 ? current.label : "\u00a0"}</p>
            <p key={`l${step}`} className="animate-rise text-sm text-brand-muted [animation-delay:80ms]">{step >= 0 ? current.line : "\u00a0"}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
