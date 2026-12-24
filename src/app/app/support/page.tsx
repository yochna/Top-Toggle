import { requireCustomer } from "@/lib/auth/context";
import { myFeedback } from "@/lib/feedback";
import { fmtDate } from "@/lib/bookings";
import { FEEDBACK_KIND, FEEDBACK_STATUS } from "@/lib/validation/feedback";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";
import { Badge } from "@/components/ui/badge";
import { SupportForm } from "@/components/feedback/support-form";

export const metadata = { title: "Support" };

export default async function SupportPage() {
  await requireCustomer();
  const list = await myFeedback();
  const wa = waMeLink(dispatchWhatsAppNumber(), "Hi Tap & Toggle, I need help.");
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Support</h1>
        <p className="mt-1 text-muted-foreground">Our team aims to respond within 48–72 hours.{wa && <> You can also <a href={wa} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-deep underline underline-offset-4">write on WhatsApp</a>.</>}</p>
      </div>
      <section className="rounded-2xl border bg-card p-5"><SupportForm /></section>
      {list.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold">Your messages</h2>
          <ul className="divide-y rounded-2xl border bg-card">
            {list.map((f) => (
              <li key={f.reference} className="space-y-2 p-5 text-sm">
                <p className="flex flex-wrap items-center gap-2"><span className="font-semibold tabular-nums">{f.reference}</span><Badge tone={FEEDBACK_STATUS[f.status][1]}>{FEEDBACK_STATUS[f.status][0]}</Badge><span className="text-muted-foreground">{FEEDBACK_KIND[f.kind]}, {fmtDate(f.created_at)}</span></p>
                <p className="whitespace-pre-wrap break-words">{f.message}</p>
                {f.resolution && <p className="rounded-xl bg-secondary px-4 py-3"><span className="font-semibold">Our answer: </span>{f.resolution}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
