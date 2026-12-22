/**
 * What the help chat says without AI: free, instant and always the same facts.
 * Pure, so it is unit tested. Anything about a booking comes from the database.
 */
import { STATUS, type ChatBooking } from "../whatsapp/replies.ts";

export const TOPICS = {
  status: "Where is my Pro?",
  prices: "Prices",
  book: "Book a repair",
  visit: "Visit charge",
  change: "Change or cancel",
  pay: "How do I pay?",
  problem: "Problem with the work",
  code: "Arrival code",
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
    `${(STATUS[b.status] ?? b.status).replace(/^./, (c) => c.toUpperCase())}${b.technician && b.status !== "cancelled" ? `. Your Pro is ${b.technician}.` : "."}`,
    b.pending_estimate ? `An estimate of ${rupees(b.pending_estimate)} is waiting for your answer.` : null,
    b.payment && b.payment.due > 0 ? `${rupees(b.payment.due)} left to pay.` : null,
  ].filter(Boolean).join("\n")).join("\n\n");
  return { text: live.length ? text : `Nothing is in progress. Your last job:\n${text}`, links: show.map((b) => ({ href: b.link, label: `Open ${b.reference}` })) };
}

export type Facts = { signedIn: boolean; visit: number; areas: string[]; services: string[] };

/** Every topic except `status`, which needs the customer's jobs. */
export function answerTopic(topic: Exclude<Topic, "status">, f: Facts): HelpAnswer {
  const jobs: HelpLink = { href: "/app/jobs", label: "My jobs" };
  const fee = f.visit > 0 ? rupees(f.visit) : null;
  switch (topic) {
    case "prices": return { text: `Our rate card shows the price of each job.${fee ? ` The visit charge is ${fee}.` : ""} If a job isn't listed, the Pro checks it and sends you a price. You decide before any extra work.`, links: [{ href: "/#services", label: "See the rate card" }], topics: ["visit", "book"] };
    case "book": return { text: `Pick the problem, your address and a time. Booking is free.${f.services.length ? ` We do: ${f.services.join(", ")}.` : ""}`, links: [{ href: "/app/book", label: "Book a repair" }] };
    case "visit": return { text: fee ? `${fee}, paid to the Pro when they reach your door, by UPI or cash. If nobody comes, or you cancel before they arrive, you pay nothing.` : "There's no visit charge right now.", topics: ["prices", "pay"] };
    case "change": return { text: "Open the job. Until your Pro sets off you can choose a new time or cancel there, free.", links: [jobs] };
    case "pay": return { text: `${fee ? `Pay the ${fee} visit charge when the Pro arrives, and the work once it's done.` : "Pay once the work is done."} You pay the Pro by UPI or cash. Your job page shows the amount and your receipts.`, links: [jobs] };
    case "problem": return { text: "Open the finished job and tap Raise a complaint. Our team checks it with you and can arrange another visit.", links: [jobs, { href: "/app/complaints", label: "My complaints" }], topics: ["person"] };
    case "code": return { text: "It's a 4-digit code on your job page once the Pro sets off. Tell it only to the Pro at your door. It proves they came.", links: [jobs] };
    case "areas": return { text: f.areas.length ? `We work in ${f.areas.slice(0, 12).join(", ")}${f.areas.length > 12 ? " and nearby areas" : ""}. Your pincode is checked when you add an address.` : "Add your address and we'll check whether we cover it.", links: [{ href: "/app/addresses/new", label: "Check my address" }] };
    case "join": return { text: "Sign up, choose your work and area, and add a photo ID. Our team checks it before you can take jobs.", links: [{ href: "/pro/join", label: "Apply as a Pro" }] };
    case "person": return f.signedIn
      ? { text: "Write what you need. Our team will see it with your latest job and phone number.", askPerson: true }
      : { text: "Sign in and send us a message here, or use a contact below.", links: [{ href: "/login?next=/app", label: "Sign in" }] };
  }
}

export const NOT_SURE = "I'm not sure about that one. Pick a topic, or send your question to our team.";
