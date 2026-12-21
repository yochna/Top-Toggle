import { CheckCircle2, CircleDashed, Mail, MessageCircle, Smartphone, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";

type Stat = { status: string; total: number; last_error: string | null };
const LABEL: Record<string, string> = { sent: "Sent", queued: "Queued", failed: "Failed", skipped: "Skipped", pending_integration: "Not sent (email not set up)" };

function Row({ icon, name, state, tone, children }: { icon: React.ReactNode; name: string; state: string; tone: "green" | "amber" | "neutral"; children: React.ReactNode }) {
  return (
    <li className="flex gap-4 px-5 py-4">
      <span className="mt-0.5 text-muted-foreground">{icon}</span>
      <div className="min-w-0 flex-1 space-y-1.5 text-sm">
        <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{name}</span><Badge tone={tone}>{tone === "green" ? <CheckCircle2 className="h-3 w-3" /> : <CircleDashed className="h-3 w-3" />}{state}</Badge></div>
        {children}
      </div>
    </li>
  );
}

/** Status of external integrations. Values come from server env; secrets are never shown. */
export function IntegrationsPanel({ emailConfigured, cronConfigured, stats }: { emailConfigured: boolean; cronConfigured: boolean; stats: Stat[] }) {
  const lastError = stats.find((s) => s.last_error)?.last_error;
  return (
    <div className="max-w-3xl space-y-3">
      <p className="text-sm text-muted-foreground">In-app notifications always work. The services below are set up by your platform operator through environment settings.</p>
      <ul className="divide-y rounded-xl border bg-card">
        <Row icon={<Mail className="h-5 w-5" />} name="Email notifications (Resend)" state={emailConfigured && cronConfigured ? "Active" : "Pending setup"} tone={emailConfigured && cronConfigured ? "green" : "amber"}>
          <p className="text-muted-foreground">
            {emailConfigured
              ? cronConfigured ? "Updates are emailed every few minutes." : "Email is configured but the delivery schedule (CRON_SECRET) is not, so nothing is sent yet."
              : "Not configured (RESEND_API_KEY, NOTIFICATIONS_FROM_EMAIL). Emails are recorded as not sent; residents still get in-app updates."}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {stats.length ? stats.map((s) => <Badge key={s.status} tone="outline">{LABEL[s.status] ?? s.status}: {s.total}</Badge>) : <span className="text-xs text-muted-foreground">No emails in the last 7 days.</span>}
          </div>
          {lastError && <p className="text-xs text-amber-800">Last problem: {lastError}</p>}
        </Row>
        <Row icon={<Smartphone className="h-5 w-5" />} name="Phone OTP sign-in (SMS)" state="Set up in Supabase" tone="neutral">
          <p className="text-muted-foreground">Phone sign-in works once an SMS provider is configured in Supabase Authentication. Email sign-in works without it.</p>
        </Row>
        <Row icon={<Wallet className="h-5 w-5" />} name="Online payments (Razorpay)" state="Not available yet" tone="neutral">
          <p className="text-muted-foreground">Payments are recorded by the office with numbered receipts. Online payment will be added later.</p>
        </Row>
        <Row icon={<MessageCircle className="h-5 w-5" />} name="WhatsApp updates (official Business API)" state="Not available yet" tone="neutral">
          <p className="text-muted-foreground">Planned through the official WhatsApp Business Platform only.</p>
        </Row>
      </ul>
    </div>
  );
}
