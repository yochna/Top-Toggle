"use client";

import { LazyMotion, MotionConfig, domAnimation, m } from "framer-motion";

const EASE = [0.2, 0.7, 0.2, 1] as const;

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

export function StaggerItem({ children, className, as = "li" }: { children: React.ReactNode; className?: string; as?: "li" | "div" }) {
  const C = m[as];
  return <C className={`js-reveal ${className ?? ""}`} variants={{ off: { opacity: 0, y: 26 }, on: { opacity: 1, y: 0, transition: { duration: 0.55, ease: EASE } } }}>{children}</C>;
}

/** The brush stroke under the headline, drawn once. */
export function Underline({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 22" preserveAspectRatio="none" className={className} aria-hidden>
      <m.path d="M6 15 C 90 5, 220 3, 394 9 C 300 8, 190 11, 120 18" fill="none" stroke="#F2B33D" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, delay: 0.55, ease: "easeInOut" }} />
    </svg>
  );
}
