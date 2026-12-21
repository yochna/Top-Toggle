import Link from "next/link";
import { Ban, Clock, FileText, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProStatus } from "@/lib/pro";

/** Shown instead of jobs until the Pro is approved. */
export function ProStatusCard({ status, note }: { status: ProStatus; note: string | null }) {
  const c = {
    draft: { icon: FileText, title: "Finish your application", body: "Add a photo ID and send your profile for review.", cta: "Continue" },
    pending: { icon: Clock, title: "We're checking your application", body: "You'll get a notification once it's reviewed. You can't see or take jobs until then.", cta: null },
    rejected: { icon: XCircle, title: "Your application wasn't approved", body: note ?? "Update your details and send it again.", cta: "Update and resend" },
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
