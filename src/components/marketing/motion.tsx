"use client";

import { LazyMotion, MotionConfig, domAnimation, m } from "framer-motion";

const EASE = [0.16, 1, 0.3, 1] as const;
const SPRING = { type: "spring", stiffness: 200, damping: 22 } as const;

/** Loads Framer Motion's small feature set and turns movement off for people who asked for less. */
export function Motion({ children }: { children: React.ReactNode }) {
  return <LazyMotion features={domAnimation} strict><MotionConfig reducedMotion="user">{children}</MotionConfig></LazyMotion>;
}

/** A block that settles into place the first time it is scrolled to. */
export function Reveal({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <m.div className={`js-reveal ${className ?? ""}`} initial={{ opacity: 0, y: 22 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.2 }} transition={{ duration: 0.6, ease: EASE, delay }}>
      {children}
    </m.div>
  );
}

/** List whose items arrive one after another. */
export function Stagger({ children, className, as = "ul" }: { children: React.ReactNode; className?: string; as?: "ul" | "ol" | "dl" | "div" }) {
  const C = m[as];
  return <C className={className} initial="off" whileInView="on" viewport={{ once: true, amount: 0.15 }} variants={{ on: { transition: { staggerChildren: 0.09 } } }}>{children}</C>;
}

/** `lift`: a card that rises a little under the pointer. */
export function StaggerItem({ children, className, as = "li", lift }: { children: React.ReactNode; className?: string; as?: "li" | "div"; lift?: boolean }) {
  const C = m[as];
  return <C className={`js-reveal ${className ?? ""}`} variants={{ off: { opacity: 0, y: 26 }, on: { opacity: 1, y: 0, transition: SPRING } }} whileHover={lift ? { y: -5, transition: { type: "spring", stiffness: 320, damping: 20 } } : undefined}>{children}</C>;
}

/** The brush stroke under the headline, drawn once. */
export function Underline({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 22" preserveAspectRatio="none" className={className} aria-hidden>
      <m.path d="M6 15 C 90 5, 220 3, 394 9 C 300 8, 190 11, 120 18" fill="none" stroke="#F2B33D" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, delay: 0.55, ease: "easeInOut" }} />
    </svg>
  );
}

const RIBBONS = {
  wave: "M -90 210 C 120 75, 290 65, 450 225 C 630 405, 810 420, 1015 245 C 1190 95, 1325 110, 1520 260",
  low: "M -70 760 C 145 615, 315 585, 495 725 C 685 872, 910 855, 1135 670 C 1280 550, 1395 570, 1530 660",
  hero: "M -60 250 C 150 90, 300 150, 430 330 C 560 510, 720 560, 860 400 C 960 285, 1090 250, 1500 420",
} as const;

/** A wide ribbon behind a section. It draws itself the first time it is seen. */
export function Ribbon({ path, className, width = 70, delay = 0 }: { path: keyof typeof RIBBONS; className?: string; width?: number; delay?: number }) {
  return (
    <svg viewBox="0 0 1440 900" fill="none" preserveAspectRatio="xMidYMid slice" className={`pointer-events-none absolute inset-0 -z-10 h-full w-full ${className ?? ""}`} aria-hidden>
      <m.path d={RIBBONS[path]} stroke="currentColor" strokeWidth={width} strokeLinecap="round" initial={{ pathLength: 0 }} whileInView={{ pathLength: 1 }} viewport={{ once: true, amount: 0.1 }} transition={{ duration: 1.25, delay, ease: EASE }} />
    </svg>
  );
}
