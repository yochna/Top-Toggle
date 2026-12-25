import { test } from "node:test";
import assert from "node:assert/strict";
import { answerTopic, describeJobs, isDanger, matchTopic, TOPICS, type Topic } from "../../src/lib/help/answers.ts";
import { answerScreen, closestService, describeScreen, nextFor, screenQuestions } from "../../src/lib/help/screen.ts";
import type { BookingContext } from "../../src/lib/help/context.ts";
import { redact } from "../../src/lib/help/redact.ts";
import type { ChatBooking } from "../../src/lib/whatsapp/replies.ts";

test("everyday questions reach the right answer", () => {
  const cases: [string, Topic | null][] = [
    ["Where is my pro?", "status"], ["pro kab aayega", "status"], ["how much for a fan", "prices"], ["kitna lagega", "prices"],
    ["I want to cancel", "change"], ["Can I change the time", "change"], ["it's not fixed", "problem"], ["I want a refund", "problem"],
    ["what is the visit charge", "visit"], ["can I pay by UPI", "pay"], ["Where do you work?", "areas"], ["do you serve Kharadi", "areas"],
    ["let me talk to a human", "person"], ["what is the arrival code", "code"], ["I need a plumber", "book"], ["how to become a pro", "join"], ["qwerty", null],
  ];
  for (const [q, t] of cases) assert.equal(matchTopic(q), t, q);
});

test("danger is noticed, ordinary words are not", () => {
  for (const s of ["there is a gas leak", "the switch is sparking", "I got a shock", "smoke from the AC"]) assert.ok(isDanger(s), s);
  for (const s of ["fan not working", "gas stove cleaning price", "shocked by the price"]) assert.ok(!isDanger(s), s);
});

const job = (o: Partial<ChatBooking>): ChatBooking => ({ reference: "TT-2612-0001", service: "Electrician", issue: "Fan repair", status: "on_the_way", when: "today 10 am", technician: "Ravi", pending_estimate: null, visit_charge: null, payment: null, online_refunds: null, complaints: null, link: "/app/jobs/1", ...o });

test("a job is described only by what the database says", () => {
  const a = describeJobs([job({}), job({ reference: "TT-2612-0002", status: "closed" })]);
  assert.match(a.text, /Pro on the way\. Your Pro is Ravi\./);
  assert.deepEqual(a.links, [{ href: "/app/jobs/1", label: "Open TT-2612-0001" }]);
  assert.match(describeJobs([job({ status: "cancelled" })]).text, /Nothing is in progress/);
  assert.doesNotMatch(describeJobs([job({ status: "cancelled" })]).text, /Ravi/);
  assert.equal(describeJobs([]).links?.[0].href, "/app/book");
});

test("no answer mentions how the visit charge is split", () => {
  const f = { signedIn: true, visit: 50, urgent: 150, areas: ["Kharadi"], services: ["Plumber"] };
  for (const t of Object.keys(TOPICS) as Topic[]) if (t !== "status") assert.doesNotMatch(answerTopic(t, f).text, /₹\s?(20|30|100)\b|share|commission/i, t);
  assert.match(answerTopic("visit", f).text, /₹50.*₹150/);
  assert.match(answerTopic("visit", f).text, /never paid in cash/);
  assert.ok(answerTopic("person", f).askPerson && !answerTopic("person", { ...f, signedIn: false }).askPerson);
});

test("personal details are taken out before a free AI sees a question", () => {
  const cases = [
    ["call 9876543210", "call [number]"], ["call +91 98765-43210 now", "call [number] now"], ["mail a.b@x.in", "mail [contact]"], ["pay ravi@okaxis", "pay [contact]"],
    ["job TT-2612-0061 late", "job [booking] late"], ["code is 0805", "code is [number]"], ["code ०८०५", "code [number]"], ["is ₹1,500 fair for 2 fans", "is ₹1,500 fair for 2 fans"], ["rs 9876543210", "[number]"],
  ];
  for (const [q, want] of cases) assert.equal(redact(q), want, q);
});

test("nobody is offered a phone call, and a reply time is only an aim", () => {
  const f = { signedIn: true, visit: 50, urgent: 150, areas: [], services: [] };
  for (const signedIn of [true, false]) {
    const a = answerTopic("person", { ...f, signedIn });
    assert.match(a.text, /aims to respond within 48–72 hours/);
    assert.ok(!a.links?.some((l) => l.href.startsWith("tel:") || /call/i.test(l.label)));
  }
});

test("an approved job says what is waited for", () => {
  const at = (status: string) => job({ status: "assigned", visit_charge: { amount: 50, status } });
  assert.match(nextFor({ ...at("due"), rate_first: "TT-20261201-01" }), /First rate your last visit \(TT-20261201-01\).*Then you can pay/);
  assert.doesNotMatch(nextFor(at("due")), /rate/i);
  assert.match(describeJobs([at("due")]).text, /visit charge to be paid/);
  assert.match(nextFor(at("due")), /Pay the visit charge by UPI/);
  assert.match(nextFor(at("checking")), /checking your payment/);
  assert.doesNotMatch(nextFor(at("paid")), /Pay the visit/);
  assert.match(nextFor(job({ status: "open" })), /still cancel/);
});

const screen = (o: Partial<BookingContext>): BookingContext => ({ screen: "booking", step: "issue", service: "Electrician", issue: null, description: null, photos: 0, urgent: false, urgentAvailable: true, when: null, missing: [], ...o });
const facts = { standard: 50, urgent: 150, services: [{ name: "Electrician", issues: ["Fan not working", "Switch or socket"] }, { name: "Plumber", issues: ["Tap leaking", "Blocked drain"] }] };

test("the assistant answers about the screen the customer is on", () => {
  const ask = (q: string, o: Partial<BookingContext> = {}) => answerScreen(q, screen(o), facts)?.text ?? "";
  assert.match(ask("Is this the right service?", { description: "The kitchen tap is leaking" }), /more like Plumber/);
  assert.match(ask("Is this the right service?", { description: "The fan makes noise" }), /Yes, Electrician fits/);
  assert.match(ask("Why am I being asked for a photo?"), /photo lets our team/);
  assert.match(ask("Do I need an urgent booking?"), /₹150 instead of ₹50.*can't promise/);
  assert.match(ask("Do I need an urgent booking?", { urgentAvailable: false }), /no urgent booking/);
  assert.match(ask("What happens next?", { missing: ["Add a photo"] }), /Still needed here: Add a photo.*address/);
  assert.match(ask("When do I pay?", { step: "review", urgent: true }), /₹150/);
  assert.equal(answerScreen("tell me a joke", screen({}), facts), null);
  assert.ok(screenQuestions(screen({ step: "when" })).includes("Do I need an urgent booking?"));
  assert.equal(closestService("something is wrong", facts.services), null);
});

test("what an AI is told about the screen has no contact details", () => {
  const t = describeScreen(screen({ description: "Fan dead, call 98765 43210 or a@b.in" }), redact);
  assert.match(t, /Service chosen: Electrician/);
  assert.doesNotMatch(t, /98765|a@b/);
});
