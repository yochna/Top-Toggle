/**
 * Help about the exact screen a customer is on, without AI. Pure, so it is
 * unit tested. `describeScreen` is also what an AI is told about the screen:
 * it holds the service, problem and time, never an address, name or number.
 */
import type { ChatBooking } from "../whatsapp/replies.ts";
import type { BookingContext } from "./context.ts";
import type { HelpAnswer } from "./answers.ts";

export const ASK = {
  right: "Is this the right service?",
  select: "What should I select?",
  next: "What happens next?",
  urgent: "Do I need an urgent booking?",
  image: "Why am I being asked for a photo?",
  flat: "Why do you need my flat and building?",
  stuck: "Why can't I continue?",
  cancel: "Can I cancel later?",
  pay: "When do I pay?",
} as const;
type Ask = keyof typeof ASK;

const BY_STEP: Record<BookingContext["step"], Ask[]> = {
  service: ["select", "next"],
  issue: ["right", "select", "image"],
  where: ["flat", "next"],
  when: ["urgent", "select", "next"],
  review: ["next", "pay", "cancel"],
};
/** Questions to offer on this screen. */
export function screenQuestions(c: { screen: "booking"; step: BookingContext["step"]; missing: string[] } | { screen: "job" }): string[] {
  if (c.screen === "job") return [ASK.next];
  return [...BY_STEP[c.step], ...(c.missing.length ? ["stuck" as const] : [])].map((k) => ASK[k]);
}

const STEP_NAME: Record<BookingContext["step"], string> = { service: "choosing a service", issue: "describing the problem", where: "entering the address", when: "choosing a time", review: "checking everything before sending the request" };
const AFTER: Record<BookingContext["step"], string> = {
  service: "Next you describe the problem and add a photo. Then the address, the time, and a last check.",
  issue: "Next is your address, then the time. You check everything before you send it.",
  where: "Next you choose a time. Then you check everything and send your request.",
  when: "Next you check everything and send your request.",
  review: "You send the request and our team reviews it. If they approve it, it goes to a free society-approved Pro and you pay the visit charge by UPI. The Pro sets off after we've checked that payment.",
};

export function describeScreen(c: BookingContext, clean: (s: string) => string = (s) => s): string {
  return [
    `They are on the booking page, ${STEP_NAME[c.step]}. Nothing has been sent yet.`,
    c.service ? `Service chosen: ${c.service}.` : "No service chosen yet.",
    c.issue ? `Problem chosen: ${c.issue}.` : null,
    c.description ? `Their description: "${clean(c.description)}"` : "No description written yet.",
    `Photos added: ${c.photos} (at least one is required).`,
    `Type: ${c.urgent ? "urgent" : "standard"}.${c.urgentAvailable ? "" : " This service has no urgent booking."}`,
    c.when ? `Time chosen: ${c.when}.` : null,
    c.missing.length ? `The page says this is still needed: ${c.missing.join("; ")}.` : null,
    `What comes after this step: ${AFTER[c.step]}`,
  ].filter(Boolean).join("\n");
}

const WORDS: [Ask, RegExp][] = [
  ["image", /\b(photo\w*|image\w*|picture\w*|pic)\b/],
  ["flat", /\b(flat|building|house number|address)\b/],
  ["urgent", /\b(urgent\w*|emergency|right now|immediately)\b/],
  ["right", /\b(right|correct|wrong|suitable)\b.*\b(service|option|category|one)\b|\bis this (right|correct)\b/],
  ["stuck", /\b(can'?t|cannot|won'?t|not able|unable|stuck|disabled|error)\b/],
  ["next", /\b(next|after (this|that|i)|then what|what happens)\b/],
  ["cancel", /\bcancel\w*\b/],
  ["pay", /\b(pay|when do i pay|payment)\b/],
  ["select", /\b(select|choose|pick|which (one|service|option|time|slot)|what should i)\b/],
];

const stems = (s: string) => new Set((s.toLowerCase().match(/[a-z]{3,}/g) ?? []).map((w) => w.slice(0, 5)));
const COMMON = stems("the and for not are was has can our its you off new old get one two work working works need needs please with this that from have does problem issue repair other something home house");

/** The listed service whose name and jobs share most words with the customer's own words. */
export function closestService(text: string, services: { name: string; issues: string[] }[]): string | null {
  const said = stems(text);
  const scored = services.map((s) => ({ name: s.name, n: [...stems([s.name, ...s.issues].join(" "))].filter((w) => said.has(w) && !COMMON.has(w)).length })).sort((a, b) => b.n - a.n);
  return scored[0]?.n > 0 && scored[0].n > (scored[1]?.n ?? 0) ? scored[0].name : null;
}

type Facts = { standard: number; urgent: number; services: { name: string; issues: string[] }[] };
const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Null when the question isn't about this screen. */
export function answerScreen(question: string, c: BookingContext, f: Facts): HelpAnswer | null {
  const q = question.toLowerCase().replace(/[’‘]/g, "'");
  const ask = WORDS.find(([, re]) => re.test(q))?.[0];
  if (!ask) return null;
  const words = [c.issue, c.description].filter(Boolean).join(" ");
  const guess = words ? closestService(words, f.services) : null;
  const need = c.missing.length ? `Still needed here: ${c.missing.join(", ")}.` : null;
  const text = (() => {
    switch (ask) {
      case "image": return `A photo lets our team see the problem and send the right Pro with the right tools.${c.photos ? ` You've added ${c.photos}, so this part is done.` : " Take one of the problem itself. Leave people and documents out of it."}`;
      case "flat": return "The Pro needs your flat and building to find your door. Only our team and the Pro who gets your job can see them.";
      case "urgent":
        if (!c.urgentAvailable) return `${c.service ?? "This service"} has no urgent booking. Pick the earliest time that suits you. If anyone is in danger, call 112.`;
        return `Choose urgent only if it can't wait for a normal time, like water you can't stop. The visit charge is then ${rs(f.urgent)} instead of ${rs(f.standard)}. Our team is alerted at once, but we can't promise that a Pro is free. If anyone is in danger, call 112.`;
      case "right":
        if (!c.service) return guess ? `From what you wrote, ${guess} looks closest.` : "Choose a service first and I can check it with you.";
        if (guess && guess !== c.service) return `What you wrote sounds more like ${guess} than ${c.service}. You can go back and change it.`;
        return guess ? `Yes, ${c.service} fits what you described.` : `You picked ${c.service}${c.issue ? ` for “${c.issue}”` : ""}. Describe the problem in a few words. Our team checks it before it goes to a Pro.`;
      case "stuck": return need ?? "Everything on this step looks filled in. If the button still doesn't work, reload the page or send our team a message.";
      case "next": return [need, AFTER[c.step]].filter(Boolean).join(" ");
      case "cancel": return "You can cancel it yourself, free, until our team approves the request. After that you can ask us to cancel, and our team decides.";
      case "pay": return `You pay nothing to send the request. After our team approves it you pay the ${rs(c.urgent ? f.urgent : f.standard)} visit charge by UPI. You pay for the work once it's done.`;
      case "select":
        if (c.step === "service") return guess ? `From what you wrote, ${guess} looks closest.` : `Pick the trade that matches the problem: ${f.services.map((s) => s.name).join(", ")}. If you're not sure, pick the closest one and describe it.`;
        if (c.step === "issue") return "Pick the closest problem in the list, or Something else. Then say what is wrong and since when, and add a photo.";
        if (c.step === "when") return `Pick any time you'll be home. Full times aren't shown.${c.urgentAvailable ? " Choose urgent only if it can't wait." : ""}`;
        return need ?? "Check the details and continue.";
    }
  })();
  return ask === "right" || ask === "stuck" ? { text, topics: ["person"] } : { text };
}

/** What the customer has to do, or wait for, on a booking they already made. */
export function nextFor(b: ChatBooking): string {
  const pay = b.visit_charge?.status;
  switch (b.status) {
    case "open": return "Our team is checking your request. It's confirmed once it's approved and a society-approved Pro has it. You'll get an alert when it's approved. You can still cancel it yourself.";
    case "assigned":
      if (b.rate_first) return `Your request is approved. First rate your last visit (${b.rate_first}) at the top of this page. It takes a few seconds. ${pay === "due" ? "Then you can pay the visit charge." : "Then your Pro can set off."}`;
      if (pay === "due") return `Your request is approved. Pay the visit charge by UPI on this page and enter the UPI reference. The Pro sets off after we've checked it.`;
      if (pay === "checking") return "We're checking your payment in our account. The Pro can set off once that's done.";
      return "Your Pro will set off for your visit time. You'll get an alert.";
    case "on_the_way": return "Your Pro is on the way. Give them the arrival code on this page only when they're at your door.";
    case "arrived": return "The Pro is looking at the problem. If it needs extra work, you'll get an estimate to approve first.";
    case "awaiting_approval": return "An estimate is waiting for you on this page. Work goes on only after you approve it.";
    case "in_progress": return "The Pro is working. When they finish you'll get a completion code.";
    case "work_completed": return "Check the work. If you're happy with it, give the Pro the completion code on this page.";
    case "closed": return "This booking is complete. Your receipts and rating are on this page. If something isn't right, tap Raise a complaint.";
    default: return "This booking is cancelled. Nothing more will happen on it.";
  }
}
