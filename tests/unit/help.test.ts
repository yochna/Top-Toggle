import { test } from "node:test";
import assert from "node:assert/strict";
import { answerTopic, describeJobs, isDanger, matchTopic, TOPICS, type Topic } from "../../src/lib/help/answers.ts";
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
  const f = { signedIn: true, visit: 50, areas: ["Kharadi"], services: ["Plumber"] };
  for (const t of Object.keys(TOPICS) as Topic[]) if (t !== "status") assert.doesNotMatch(answerTopic(t, f).text, /₹\s?(20|30)\b|share|commission/i, t);
  assert.match(answerTopic("visit", f).text, /₹50/);
  assert.ok(answerTopic("person", f).askPerson && !answerTopic("person", { ...f, signedIn: false }).askPerson);
});

test("personal details are taken out before a free AI sees a question", () => {
  const cases = [
    ["call 9876543210", "call [number]"], ["call +91 98765-43210 now", "call [number] now"], ["mail a.b@x.in", "mail [contact]"], ["pay ravi@okaxis", "pay [contact]"],
    ["job TT-2612-0061 late", "job [booking] late"], ["code is 0805", "code is [number]"], ["code ०८०५", "code [number]"], ["is ₹1,500 fair for 2 fans", "is ₹1,500 fair for 2 fans"], ["rs 9876543210", "[number]"],
  ];
  for (const [q, want] of cases) assert.equal(redact(q), want, q);
});
