import Link from "next/link";
import { Ban, Clock, FileText, ShieldCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProStatus } from "@/lib/pro";

/** Shown until staff have verified a Pro, or once they stop the account. */
export function ProStatusCard({ status, note, needsId = false }: { status: ProStatus; note: string | null; needsId?: boolean }) {
  const c = {
    draft: { icon: FileText, title: "Finish your setup", body: "Add your details and a photo ID, then submit them for review.", cta: "Continue" },
    pending: needsId ? { icon: FileText, title: "Upload your photo ID", body: "Every Pro's ID is checked before their first job. It takes a minute to upload.", cta: "Upload photo ID" } : { icon: Clock, title: "We're checking your details", body: "Apply to a society you work in. Its admin checks you, and you can get jobs once they approve you.", cta: "View my application" },
    rejected: { icon: XCircle, title: "Your application needs changes", body: note ?? "Check your details and documents, then submit again.", cta: "Update details" },
    suspended: { icon: Ban, title: "Your account is suspended", body: note ?? "Contact support to find out more.", cta: null },
    deactivated: { icon: Ban, title: "Your account is deactivated", body: note ?? "Contact support if you want to work with us again.", cta: null },
    approved: { icon: ShieldCheck, title: "You're verified", body: "Go on duty so our team can give you jobs.", cta: null },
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
