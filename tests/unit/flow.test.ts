import { test } from "node:test";
import assert from "node:assert/strict";
import { bookingBadge, currentStage, fmtSlot, slotLength, stagesFor, type Progress } from "../../src/lib/bookings.ts";
import { buildInsights, MIN_BOOKINGS, type InsightData } from "../../src/lib/insights.ts";
import { feedbackSchema, imageType } from "../../src/lib/validation/feedback.ts";

const p = (o: Partial<Progress>): Progress => ({ status: "open", flow: 2, visit_payment_status: "not_due", review_started_at: null, rejected_at: null, ...o });

test("the tracker follows the real status and payment", () => {
  const cases: [Partial<Progress>, string][] = [
    [{}, "submitted"], [{ review_started_at: "x" }, "reviewing"],
    [{ status: "assigned", visit_payment_status: "due" }, "payment"], [{ status: "assigned", visit_payment_status: "checking" }, "payment"],
    [{ status: "assigned", visit_payment_status: "paid" }, "paid"], [{ status: "assigned", visit_payment_status: "waived" }, "approved"],
    [{ status: "on_the_way", visit_payment_status: "paid" }, "travel"], [{ status: "arrived" }, "inspection"], [{ status: "awaiting_approval" }, "inspection"],
    [{ status: "in_progress" }, "working"], [{ status: "work_completed" }, "verify"], [{ status: "closed" }, "done"],
  ];
  for (const [o, want] of cases) assert.equal(currentStage(p(o)), want, JSON.stringify(o));
  assert.equal(stagesFor(p({}), 50).length, 11);
  assert.equal(stagesFor(p({ visit_payment_status: "waived" }), 50).length, 9);
});

test("a payment that isn't checked never shows as paid", () => {
  for (const visit_payment_status of ["due", "checking"] as const) for (const pro of [true, false]) assert.doesNotMatch(bookingBadge(p({ status: "assigned", visit_payment_status }), pro).label, /confirmed|ready/i);
  assert.equal(bookingBadge(p({ status: "cancelled", rejected_at: "x" })).label, "Not accepted");
});

test("times read naturally", () => {
  assert.equal(fmtSlot("14:00:00"), "2 pm to 3 pm");
  assert.equal(fmtSlot("11:30:00", 90), "11:30 am to 1 pm");
  assert.equal(slotLength([{ day: "a", slot: "10:00:00" }, { day: "a", slot: "11:30:00" }]), 90);
});

const empty: InsightData = {
  from: "2026-12-01", to: "2026-12-30", days: 30, bookings: 0, previous: 0, urgent: 0, completed: 0, cancelled_waiting: 0, cancelled_approved: 0, rejected: 0, missed: 0, approve_minutes: null, approved: 0,
  payments_refused: 0, payments_checked: 0, visit_charge: 50, urgent_charge: 150, per_day: [], weekdays: [], hours: [], full_slots: 0, categories: [], areas: [], feedback: {}, ratings: 0, rating: null, low_ratings: 0,
  complaints: 0, complaints_previous: 0, revenue: 0, revenue_previous: 0,
};
const cat = { name: "Plumber", n: 0, previous: 0, urgent: 0, cancelled: 0, pros: 3, complaints: 0, ratings: 0, rating: null, low_ratings: 0, estimates: 0, estimates_refused: 0, revenue: 0 };

test("no data means no suggestions", () => {
  assert.deepEqual(buildInsights(empty), []);
});

test("too few bookings never lead to a price suggestion", () => {
  const few = buildInsights({ ...empty, bookings: MIN_BOOKINGS - 1, categories: [{ ...cat, n: MIN_BOOKINGS - 1, previous: 2, urgent: 15 }] });
  assert.ok(!few.some((i) => i.kind === "price"));
});

test("one busy day is not called a busy weekday", () => {
  const fridays = ["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-25"];
  const says = (counts: number[]) => buildInsights({ ...empty, bookings: 40, weekdays: [{ day: 5, n: 40, of: 4 }], per_day: fridays.map((day, i) => ({ day, n: counts[i] })) }).some((i) => i.id === "weekday");
  assert.equal(says([40, 0, 0, 0]), false);
  assert.equal(says([10, 10, 10, 10]), true);
});

test("a service nobody can do is raised at once, with the reason", () => {
  const [i] = buildInsights({ ...empty, bookings: 1, categories: [{ ...cat, n: 1, pros: 0 }] });
  assert.equal(i.kind, "act");
  assert.match(i.why, /1 request/);
});

test("feedback is checked, and a file is judged by its bytes", () => {
  assert.ok(feedbackSchema.safeParse({ kind: "problem", message: "The page is blank on my phone" }).success);
  assert.ok(!feedbackSchema.safeParse({ kind: "problem", message: "bad" }).success);
  assert.ok(!feedbackSchema.safeParse({ kind: "problem", message: "The page is blank", contact: "not a contact" }).success);
  assert.equal(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(imageType(new TextEncoder().encode("<svg onload=alert(1)>")), null);
});
