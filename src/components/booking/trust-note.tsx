import { ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

type Stage = "before" | "waiting" | "given";

/**
 * Says who may come to the customer's door. It only repeats what the database
 * enforces (tt_pro_cleared): a Pro must be approved by the booking's society, or
 * by a participating society when the address isn't in one. It never claims a
 * police, government or insurance check, because nobody here does one.
 */
export function trustText({ society, moved = false, stage = "before" }: { society: string | null; moved?: boolean; stage?: Stage }): { title: string; body: string } {
  // The booking's own society closed and our team allowed another society's Pro.
  if (moved) return { title: "Pros approved by a participating society", body: `${society ? `${society} no longer works with us. ` : ""}Your request can go only to a Pro another participating society has approved.` };
  if (stage === "given") return { title: society ? `Approved by ${society}` : "Society-approved Pro", body: society ? "Your service request is handled by a Pro approved by your society." : "Your service request is handled by a Pro approved by a participating society." };
  return society
    ? { title: `Only Pros approved by ${society}`, body: stage === "waiting" ? "Only Pros approved for your society are eligible to receive your service request." : "Your service request is handled by a Pro approved by your society." }
    : { title: "Society-Approved Pros You Can Trust", body: "Only Pros approved by a participating society are eligible to receive your service request." };
}

export function TrustNote({ society, moved, stage, className }: { society: string | null; moved?: boolean; stage?: Stage; className?: string }) {
  const t = trustText({ society, moved, stage });
  return (
    <div className={cn("flex items-start gap-3.5 rounded-2xl bg-brand-mint p-4 text-brand-navy", className)} data-testid="trust-note">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-deep"><ShieldCheck className="h-5 w-5" aria-hidden /></span>
      <div className="min-w-0 text-sm">
        <p className="break-words text-[15px] font-bold leading-snug">{t.title}</p>
        <p className="mt-0.5 leading-relaxed text-brand-navy/75">{t.body}</p>
      </div>
    </div>
  );
}
