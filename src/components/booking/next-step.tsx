import { inr, type BookingStatus, type Progress } from "@/lib/bookings";

type Step = { title: string; body: string };
type Visit = { status: string; can_enter_code?: boolean } | null;
type Due = number | null | undefined;

/** What the customer should do now, and what happens next. `visit` matters only on bookings made before codes and prepayment. */
export function customerNextStep(p: Progress, visitFee: number, visit: Visit, visitDue?: Due, noPro = false): Step | null {
  switch (p.status) {
    case "open":
      if (noPro) return { title: "No approved Pro is free yet", body: `Your booking isn't confirmed${p.visit_payment_status === "paid" ? ". Your visit charge stays paid" : " and you haven't been charged"}. We'll alert you if that changes. You can wait, choose another time or cancel free.` };
      return p.review_started_at
        ? { title: "Our team is checking your request", body: "Once they approve it, it goes to a society-approved Pro who is free. We'll alert you." }
        : { title: "We have your request", body: "Our team approves or rejects each request. It's confirmed only once a society-approved Pro has it. There's nothing to pay yet." };
    case "assigned":
      if (p.flow !== 1 && p.visit_payment_status === "due") return { title: `Pay ${inr(visitFee)} to confirm your visit`, body: "Your booking is approved. Your Pro sets off once we've confirmed this payment." };
      if (p.flow !== 1 && p.visit_payment_status === "checking") return { title: "We're checking your payment", body: "Our team looks for your UPI number in our account. We'll alert you once it's confirmed." };
      return { title: "Your Pro is booked", body: "Nothing to do now. We'll alert you when they set off." };
    case "on_the_way":
      return { title: "Your Pro is on the way", body: p.flow !== 1 || visit ? "Share this code only when your Pro is at your door. It confirms they arrived." : "They'll be with you soon." };
    case "arrived":
      if (visit?.status === "claimed") return { title: "Is your Pro at the door?", body: "Tell them this code, or tap Yes." };
      if (visit?.status === "disputed") return { title: "We're checking this visit", body: "You told us nobody came. You don't owe the visit charge while we check." };
      return visitDue ? { title: `Pay your Pro ${inr(visitDue)}`, body: "This is the visit charge. Pay by UPI or cash, then they start." }
        : { title: "Your Pro is with you", body: "They check the problem first. Any extra work needs your approval before it starts." };
    case "in_progress":
      return { title: "Work has started", body: "Nothing to do now. If extra work is needed, we'll ask you first." };
    case "awaiting_approval":
      return { title: "Your Pro sent an estimate", body: "Check the price. No extra work starts until you approve it." };
    case "work_completed":
      return p.flow === 1 ? { title: "Is the problem fixed?", body: "Check the work before you answer." }
        : { title: "Check the work, then give the code", body: "Happy with it? Tell your Pro this code. That completes the booking." };
    default:
      return null;
  }
}

/** The same for the Pro; the matching button sits right below it. */
export function proNextStep(p: Progress, visit: Visit, o: { visitDue?: Due; workDue?: Due; hasPhoto?: boolean } = {}): Step | null {
  const status: BookingStatus = p.status;
  switch (status) {
    case "assigned":
      if (p.flow !== 1 && (p.visit_payment_status === "due" || p.visit_payment_status === "checking")) return { title: "Wait before you set off", body: "The customer's visit payment isn't confirmed yet. We'll alert you as soon as it is." };
      return { title: "Go to the customer", body: "Tap when you leave. The customer gets an alert." };
    case "on_the_way":
      return p.flow === 1 ? { title: "Reached the customer?", body: "Tap only when you're at their door." }
        : { title: "At the door? Ask for the arrival code", body: "The customer sees a 4-digit code on their booking. Enter it to confirm you arrived." };
    case "arrived":
      if (visit?.status === "disputed") return { title: "Wait for our team", body: "The customer says nobody came. We're checking, and you'll get an alert." };
      return visit?.can_enter_code ? { title: "Ask for the arrival code", body: "It's in the customer's app. If they can't find it, ask them to tap Yes, they arrived." }
        : o.visitDue ? { title: `Collect ${inr(o.visitDue)} visit charge`, body: "The customer scans this code, or gives you cash." }
        : { title: "Check the problem", body: "Extra work or parts needed? Send an estimate and wait for approval." };
    case "in_progress":
      return p.flow === 1 || o.hasPhoto ? { title: "Finish the work", body: "Found something extra? Send an estimate before doing it." }
        : { title: "Finish the work, then add photos", body: "Photos of the finished work are required. Found something extra? Send an estimate first." };
    case "awaiting_approval":
      return { title: "Waiting for the customer", body: "They're checking your estimate. You'll get an alert." };
    case "work_completed":
      if (p.flow !== 1) return { title: "Ask for the completion code", body: "We sent the customer a 6-digit code. They give it once they're happy with the work." };
      return o.workDue ? { title: `Collect ${inr(o.workDue)}`, body: "The customer scans this code, or gives you cash." }
        : { title: "You're done", body: "Nothing more to collect. The customer will confirm the job." };
    case "closed":
      return o.workDue ? { title: `Collect ${inr(o.workDue)}`, body: "The customer scans this code, or gives you cash." } : null;
    default:
      return null;
  }
}

export function NextStep({ step, children }: { step: Step | null; children?: React.ReactNode }) {
  if (!step) return children ? <>{children}</> : null;
  return (
    <section className="space-y-4 rounded-2xl bg-secondary p-4 sm:p-5" aria-label="What happens next">
      <div role="status">
        <h2 className="font-display text-xl font-bold leading-tight tracking-[-0.01em]">{step.title}</h2>
        <p className="mt-1 text-sm text-secondary-foreground">{step.body}</p>
      </div>
      {children}
    </section>
  );
}
