import { inr, type BookingStatus } from "@/lib/bookings";

type Step = { title: string; body: string };
type Visit = { status: string; can_enter_code?: boolean } | null;

type Due = number | null | undefined;

/** What the customer should do now, in one plain sentence. */
export function customerNextStep(status: BookingStatus, visit: Visit, visitDue?: Due): Step | null {
  switch (status) {
    case "assigned":
      return { title: "Your Pro is booked", body: "Nothing to do now. We'll alert you when they set off." };
    case "on_the_way":
      return { title: "Your Pro is on the way", body: visit ? "Tell them this code when they're at your door." : "They'll be with you soon." };
    case "arrived":
      if (visit?.status === "claimed") return { title: "Is your Pro at the door?", body: "Tell them this code, or tap Yes." };
      if (visit?.status === "disputed") return { title: "We're checking this visit", body: "You told us nobody came. You don't owe the visit charge while we check." };
      return visitDue ? { title: `Pay your Pro ${inr(visitDue)}`, body: "This is the visit charge. Pay by UPI or cash, then they start." }
        : { title: "Your Pro is with you", body: "They'll check the problem first. Extra work needs your yes." };
    case "in_progress":
      return { title: "Work has started", body: "Nothing to do now. If extra work is needed, we'll ask you first." };
    case "awaiting_approval":
      return { title: "Your Pro found extra work", body: "Check the price. They'll wait for your answer." };
    case "work_completed":
      return { title: "Is the problem fixed?", body: "Check the work before you answer." };
    default:
      return null;
  }
}

/** The same for the Pro; the matching button sits right below it. */
export function proNextStep(status: BookingStatus, visit: Visit, visitDue?: Due, workDue?: Due): Step | null {
  switch (status) {
    case "assigned":
      return { title: "Go to the customer", body: "Tap when you leave. The customer gets an alert." };
    case "on_the_way":
      return { title: "Reached the customer?", body: "Tap only when you're at their door." };
    case "arrived":
      if (visit?.status === "disputed") return { title: "Wait for our team", body: "The customer says nobody came. We're checking, and you'll get an alert." };
      return visit?.can_enter_code
        ? { title: "Ask for the arrival code", body: "It's in the customer's app. If they can't find it, ask them to tap Yes, they arrived." }
        : visitDue ? { title: `Collect ${inr(visitDue)} visit charge`, body: "The customer scans this code, or gives you cash." }
        : { title: "Check the problem", body: "Extra work or parts needed? Send an estimate first." };
    case "in_progress":
      return { title: "Finish the work", body: "Found something extra? Send an estimate before doing it." };
    case "awaiting_approval":
      return { title: "Waiting for the customer", body: "They're checking your estimate. You'll get an alert." };
    case "work_completed":
      return workDue ? { title: `Collect ${inr(workDue)}`, body: "The customer scans this code, or gives you cash." }
        : { title: "You're done", body: "Nothing more to collect. The customer will confirm the job." };
    default:
      return null;
  }
}

export function NextStep({ step, children }: { step: Step | null; children?: React.ReactNode }) {
  if (!step) return children ? <>{children}</> : null;
  return (
    <section className="space-y-4 rounded-2xl bg-secondary p-4" aria-label="What happens next">
      <div role="status">
        <h2 className="font-display text-lg font-bold leading-tight">{step.title}</h2>
        <p className="mt-1 text-sm text-secondary-foreground">{step.body}</p>
      </div>
      {children}
    </section>
  );
}
