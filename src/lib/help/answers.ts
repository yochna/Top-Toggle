/**
 * What the help chat says without AI: free, instant and always the same facts.
 * Pure, so it is unit tested. Anything about a booking comes from the database.
 */
import { statusText, type ChatBooking } from "../whatsapp/replies.ts";

export const TOPICS = {
  status: "Where is my Pro?",
  prices: "Prices",
  book: "Book a repair",
  visit: "Visit charge",
  change: "Change or cancel",
  pay: "How do I pay?",
  problem: "Problem with the work",
  code: "My codes",
  areas: "Where do you work?",
  join: "Work as a Pro",
  person: "Talk to a person",
} as const;
export type Topic = keyof typeof TOPICS;
export type HelpLink = { href: string; label: string };
export type HelpAnswer = { text: string; links?: HelpLink[]; topics?: Topic[]; /** Show the box that sends a message to our team. */ askPerson?: boolean };

export const START_TOPICS: Record<"customer" | "visitor", Topic[]> = {
  customer: ["status", "change", "pay", "problem", "person"],
  visitor: ["prices", "visit", "book", "areas", "person"],
};

// Whole words, English and common Hinglish. The first match wins, so narrow topics come first.
const WORDS: [Topic, RegExp][] = [
  ["person", /\b(human|agent|person|someone|call me|talk to|speak to|customer care|insaan|baat kar\w*)\b/],
  ["code", /\b(arrival code|code|otp)\b/],
  ["join", /\b(join|become a pro|work (as|with)|technician job|naukri|register as)\b/],
  ["change", /\b(cancel\w*|resched\w*|change|postpone|another (time|day)|different (time|day))\b/],
  ["problem", /\b(complain\w*|not (fixed|working|happy)|broke again|bad work|damage\w*|refund\w*|revisit|warranty|kharab)\b/],
  ["status", /\b(status|where|when|late|track\w*|my (booking|job|pro|request)|coming|arriv\w*|kahan|kab)\b/],
  ["visit", /\b(visit(ing)? (charge|fee)|₹ ?50|rs ?50|inspection)\b/],
  ["pay", /\b(pay\w*|upi|cash|bill|receipt|invoice|gpay|paytm|phonepe)\b/],
  ["prices", /\b(price\w*|cost\w*|rate\w*|charge\w*|how much|kitna|kitne|quote)\b/],
  ["areas", /\b(area\w*|location\w*|pincode|pune|city|serve|cover)\b/],
  ["book", /\b(book\w*|repair|fix|install\w*|need (a|an)|plumber|electrician|carpenter|cleaning|pest|painter)\b/],
];

const DANGER = /\b(gas (leak|smell)|smell\w* (of )?gas|spark\w*|fire|smoke|burning|electric shock|got (a )?shock|bleeding|injur\w*)\b/i;
/** Someone may be hurt: this comes before any other answer, AI or not. */
export const isDanger = (text: string) => DANGER.test(text);

export function matchTopic(text: string): Topic | null {
  const t = text.toLowerCase().replace(/[’‘]/g, "'");
  // "Where do you work?" is about areas, not about a booking.
  if (/\bwhere do you\b|\bdo you (work|serve|come)\b/.test(t)) return "areas";
  return WORDS.find(([, re]) => re.test(t))?.[0] ?? null;
}

const rupees = (n: number) => `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export function describeJobs(list: ChatBooking[]): HelpAnswer {
  if (!list.length) return { text: "You haven't booked anything yet.", links: [{ href: "/app/book", label: "Book a repair" }] };
  const live = list.filter((b) => !["closed", "cancelled"].includes(b.status));
  const show = (live.length ? live : list.slice(0, 1)).slice(0, 3);
  const text = show.map((b) => [
    `${b.issue ?? b.service}, ${b.when}`,
    `${statusText(b).replace(/^./, (c) => c.toUpperCase())}${b.technician && b.status !== "cancelled" ? `. Your Pro is ${b.technician}.` : "."}`,
    b.pending_estimate ? `An estimate of ${rupees(b.pending_estimate)} is waiting for your answer.` : null,
    b.payment && b.payment.due > 0 ? `${rupees(b.payment.due)} left to pay.` : null,
  ].filter(Boolean).join("\n")).join("\n\n");
  return { text: live.length ? text : `Nothing is in progress. Your last job:\n${text}`, links: show.map((b) => ({ href: b.link, label: `Open ${b.reference}` })) };
}

export type Facts = { signedIn: boolean; visit: number; /** The visit charge for an urgent booking. */ urgent: number; areas: string[]; services: string[] };

/** Every topic except `status`, which needs the customer's jobs. */
export function answerTopic(topic: Exclude<Topic, "status">, f: Facts): HelpAnswer {
  const jobs: HelpLink = { href: "/app/jobs", label: "My jobs" };
  const fee = f.visit > 0 ? rupees(f.visit) : null;
  const urgent = f.urgent > 0 && f.urgent !== f.visit ? ` For an urgent booking it is ${rupees(f.urgent)}.` : "";
  switch (topic) {
    case "prices": return { text: `Our rate card shows the price of each job.${fee ? ` The visit charge is ${fee}.${urgent}` : ""} If a job isn't listed, the Pro checks it and sends you a price. You decide before any extra work.`, links: [{ href: "/#services", label: "See the rate card" }], topics: ["visit", "book"] };
    case "book": return { text: `Pick the service, describe the problem, add a photo, then your address and a time. Sending a request is free. Our team approves or rejects it (some small fixed-price jobs may be approved automatically), and an approved request goes to a free society-approved Pro.${f.services.length ? ` We do: ${f.services.join(", ")}.` : ""}`, links: [{ href: "/app/book", label: "Book a repair" }] };
    case "visit": return { text: fee ? `${fee}, paid by UPI after our team approves your request and before the Pro sets off.${urgent} It is never paid in cash. It covers the visit, not the repair.` : "There's no visit charge right now.", topics: ["prices", "change"] };
    case "change": return { text: "Open the job. Until your request is approved you can cancel it there, free. After approval, tap Ask to cancel and our team will decide.", links: [jobs] };
    case "pay": return { text: `${fee ? `Pay the ${fee} visit charge by UPI once your request is approved, and the work once it's done.` : "Pay once the work is done."} You pay the Pro for the work by UPI or cash. Your job page shows the amount and your receipts.`, links: [jobs] };
    case "problem": return { text: "Open the finished job and tap Raise a complaint. Our team checks it with you and can arrange another visit.", links: [jobs, { href: "/app/complaints", label: "My complaints" }], topics: ["person"] };
    case "code": return { text: "You get two codes on your job page. Give the arrival code to the Pro only when they're at your door. Give the completion code only when the work is done and you're happy with it.", links: [jobs] };
    case "areas": return { text: f.areas.length ? `We work in ${f.areas.slice(0, 12).join(", ")}${f.areas.length > 12 ? " and nearby areas" : ""}. Your pincode is checked when you add an address.` : "Add your address and we'll check whether we cover it.", links: [{ href: "/app/addresses/new", label: "Check my address" }] };
    case "join": return { text: "Sign up, choose your work and area, add a photo ID and apply to a society. The society's admin checks you, and you get jobs once they approve you.", links: [{ href: "/pro/join", label: "Apply as a Pro" }] };
    case "person": return f.signedIn
      ? { text: `Write what you need and send it as a support request. ${REPLY_TIME}`, askPerson: true, links: [{ href: "/app/support", label: "My requests" }, { href: "/#feedback", label: "Leave feedback" }] }
      : { text: `Leave your question with a way to reach you. ${REPLY_TIME}`, links: [{ href: "/#feedback", label: "Leave feedback" }, { href: "/login?next=/app/support", label: "Sign in for support" }] };
  }
}

/** A target, never a promise. */
export const REPLY_TIME = "Our team aims to respond within 48–72 hours.";
export const NOT_SURE = "I'm not sure about that one. Pick a topic, or send your question to our team.";
