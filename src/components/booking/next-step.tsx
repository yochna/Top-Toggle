import { inr, type BookingStatus } from "@/lib/bookings";

type Step = { title: string; body: string };
type Visit = { status: string; can_enter_code?: boolean } | null;

type Due = number | null | undefined;

/** One plain sentence on what the customer should do now. Null where the page already asks a question. */
export function customerNextStep(status: BookingStatus, visit: Visit, visitDue?: Due): Step | null {
  switch (status) {
    case "assigned":
      return { title: "Your Pro is booked", body: "Nothing to do now. We'll alert you when they set off." };
    case "on_the_way":
      return { title: "Your Pro is on the way", body: visit ? "When they're at your door, give them the arrival code below." : "They'll be with you soon." };
    case "arrived":
      return visit?.status === "claimed"
        ? { title: "Is your Pro at the door?", body: "Give them the arrival code below, or confirm it yourself." }
        : visitDue ? { title: `Pay the ${inr(visitDue)} visit charge`, body: "Pay your Pro by UPI or cash. They start once they've recorded it." }
        : { title: "Your Pro is with you", body: "They'll look at the problem first. Any extra work needs your approval." };
    case "in_progress":
      return { title: "Work has started", body: "Nothing to do now. If extra work is needed, we'll ask you first." };
    default:
      return null;
  }
}

/** The same for the Pro; the matching buttons sit right below it. */
export function proNextStep(status: BookingStatus, visit: Visit, visitDue?: Due): Step | null {
  switch (status) {
    case "assigned":
      return { title: "Next: go to the customer", body: "Tap Start travelling when you leave. The customer gets an alert." };
    case "on_the_way":
      return { title: "Next: reach the customer", body: "Tap I've arrived only when you're at their door." };
    case "arrived":
      if (visit?.status === "disputed") return { title: "Wait for our team", body: "The customer says nobody came. We're checking, and you'll get an alert." };
      return visit?.can_enter_code
        ? { title: "Next: ask for the arrival code", body: "The customer has a 4-digit code in their app. If they can't find it, ask them to tap Yes, they arrived." }
        : visitDue ? { title: `Next: collect the ${inr(visitDue)} visit charge`, body: "Let the customer scan this code, or take cash. Record it to start the work." }
        : { title: "Next: check the problem", body: "Start work if the price covers it. If it needs more, send an estimate first." };
    case "in_progress":
      return { title: "Next: finish the work", body: "Found something extra? Send an estimate before doing it." };
    case "awaiting_approval":
      return { title: "Waiting for the customer", body: "They need to approve or decline your estimate. You'll get an alert." };
    case "work_completed":
      return { title: "Next: collect payment", body: "Record the cash or UPI you received below. The customer then confirms the job." };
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
