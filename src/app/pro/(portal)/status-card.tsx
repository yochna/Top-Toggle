import Link from "next/link";
import { Ban, Clock, FileText, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProStatus } from "@/lib/pro";

/** Shown when a Pro still needs to finish setup or is stopped by staff. */
export function ProStatusCard({ status, note }: { status: ProStatus; note: string | null }) {
  const c = {
    draft: { icon: FileText, title: "Finish your setup", body: "Add your basic details and payout information to start taking jobs.", cta: "Continue" },
    pending: { icon: Clock, title: "Finish your setup", body: "Save your profile once more and you'll be live straight away.", cta: "Continue" },
    rejected: { icon: XCircle, title: "Update your details", body: note ?? "Check your details and save again to start taking jobs.", cta: "Update details" },
    suspended: { icon: Ban, title: "Your account is suspended", body: note ?? "Contact support to find out more.", cta: null },
    approved: { icon: Clock, title: "", body: "", cta: null },
  }[status];
  const Ico = c.icon;
  return (
    <div className="rounded-2xl border bg-card p-6 text-center">
      <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-mint text-brand-deep"><Ico className="h-6 w-6" aria-hidden /></span>
      <h2 className="text-xl font-bold">{c.title}</h2>
      <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{c.body}</p>
      {c.cta && <Button asChild className="mt-4"><Link href="/pro/join">{c.cta}</Link></Button>}
    </div>
  );
}
