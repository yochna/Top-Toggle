import { cn } from "@/lib/utils";

/** Mark: a rounded tile with a toggle switch whose knob is a water drop. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("h-8 w-8", className)} aria-hidden>
      <rect width="32" height="32" rx="9" fill="#0E7A57" />
      <rect x="6" y="11" width="20" height="10" rx="5" fill="#fff" fillOpacity="0.25" />
      <path d="M21 9.5c0 0 4 4.3 4 6.8a4 4 0 1 1-8 0c0-2.5 4-6.8 4-6.8z" fill="#fff" />
    </svg>
  );
}

export function Logo({ className, withText = true, tone = "dark" }: { className?: string; withText?: boolean; tone?: "dark" | "light" }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      {withText && <span className={cn("text-[17px] font-extrabold tracking-[-0.03em]", tone === "light" ? "text-white" : "text-brand-navy")}>Tap &amp; Toggle</span>}
    </span>
  );
}
