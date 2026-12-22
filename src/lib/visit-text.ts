import { inr } from "@/lib/bookings";
import type { VisitFee, VisitFeeStatus } from "@/lib/visit-fee";

/** One line on where the charge stands, for the job's details. */
export function visitChargeText(fee: VisitFee): string {
  const state = { not_due: "due when your Pro arrives", claimed: "waiting for you to confirm", confirmed: "part of your bill", disputed: "on hold while we check", waived: "removed", refunded: "refunded" }[fee.status];
  return `${inr(fee.amount)}, ${state}${fee.resolution_note ? `. ${fee.resolution_note}` : ""}`;
}

const PRO_TEXT: Record<VisitFeeStatus, string> = {
  not_due: "", claimed: "on hold until your arrival is confirmed", confirmed: "confirmed", disputed: "on hold while our team checks",
  waived: "removed by our team", refunded: "refunded to the customer",
};

/** The Pro's own share of the visit, for the job's details. */
export function proVisitText(fee: VisitFee): string {
  return `${inr(fee.my_earning ?? 0)}, ${PRO_TEXT[fee.status]}${fee.resolution_note ? `. ${fee.resolution_note}` : ""}`;
}
