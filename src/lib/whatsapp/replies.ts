/**
 * Everything the WhatsApp chat says without AI, plus the check every AI reply
 * must pass. Pure, so it is unit tested.
 */
export type ChatBooking = {
  reference: string; service: string; issue: string | null; status: string; when: string; technician: string | null; pending_estimate: number | null;
  visit_charge: { amount: number; status: string } | null;
  /** The finished visit to rate before this one can go ahead. */
  rate_first?: string | null;
  payment: { status: string; due: number; paid: number; refunded: number } | null;
  online_refunds: { amount: number; status: string }[] | null;
  complaints: { reference: string; status: string; revisit: string | null }[] | null;
  link: string;
};

export type Command =
  | { type: "stop" | "start" | "yes" | "no" | "human" | "menu" | "status" | "prices" | "book"; reference?: undefined; text?: undefined }
  | { type: "link"; code: string; reference?: undefined; text?: undefined }
  | { type: "cancel" | "complaint"; reference: string; text: string };

/** Exact words only, so ordinary sentences are never mistaken for a command. */
export function parseCommand(text: string): Command | null {
  const t = text.trim().replace(/\s+/g, " ");
  const w = t.toLowerCase().replace(/[.!?]+$/, "");
  if (["stop", "unsubscribe", "opt out"].includes(w)) return { type: "stop" };
  if (["start", "subscribe", "opt in"].includes(w)) return { type: "start" };
  if (["yes", "y", "confirm", "yes confirm", "haan", "ha", "हाँ", "हां"].includes(w)) return { type: "yes" };
  if (["no", "n", "nahi", "नहीं"].includes(w)) return { type: "no" };
  if (["human", "agent", "person", "support", "talk to a person", "talk to a human"].includes(w)) return { type: "human" };
  if (["menu", "help", "hi", "hello", "hey", "namaste"].includes(w)) return { type: "menu" };
  if (["status", "my bookings", "booking status"].includes(w)) return { type: "status" };
  if (["price", "prices", "rates", "rate card", "services"].includes(w)) return { type: "prices" };
  if (["book", "booking", "new booking"].includes(w)) return { type: "book" };
  const link = /^link ([0-9a-z]{8})$/i.exec(t);
  if (link) return { type: "link", code: link[1].toUpperCase() };
  const act = /^(cancel|complaint) ([a-z]{2,5}-?[0-9][0-9a-z-]*) (.{5,1500})$/i.exec(t);
  if (act) return { type: act[1].toLowerCase() as "cancel" | "complaint", reference: act[2].toUpperCase(), text: act[3] };
  return null;
}

const money = (n: number) => `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const STATUS: Record<string, string> = {
  open: "waiting for approval", assigned: "approved", on_the_way: "Pro on the way", arrived: "Pro has arrived", in_progress: "work in progress",
  awaiting_approval: "estimate waiting for your approval", work_completed: "work done, waiting for your completion code", closed: "completed", cancelled: "cancelled",
};

/** Approved bookings wait for the visit charge before the Pro sets off. */
export function statusText(b: ChatBooking): string {
  if (b.status === "assigned" && b.rate_first) return `approved, waiting for your rating of ${b.rate_first} on the booking page`;
  if (b.status === "assigned" && b.visit_charge?.status === "due") return "approved, visit charge to be paid on the booking page";
  if (b.status === "assigned" && b.visit_charge?.status === "checking") return "approved, we are checking your payment";
  return STATUS[b.status] ?? b.status;
}

export function describeBookings(list: ChatBooking[], appUrl: string): string {
  if (!list.length) return "I couldn't find any bookings on your account.";
  return list.slice(0, 3).map((b) => [
    `*${b.reference}* ${b.issue ?? b.service}, ${b.when}`,
    `Status: ${statusText(b)}`,
    b.technician && b.status !== "cancelled" ? `Pro: ${b.technician}` : null,
    b.pending_estimate ? `Estimate to approve in the app: ${money(b.pending_estimate)}` : null,
    b.payment && b.payment.due > 0 ? `Balance due: ${money(b.payment.due)}` : null,
    b.payment && b.payment.paid > 0 ? `Paid: ${money(b.payment.paid)}` : null,
    ...(b.online_refunds ?? []).map((r) => `Refund ${money(r.amount)}: ${r.status === "processed" ? "processed" : r.status === "failed" ? "failed, our team will follow up" : "in progress"}`),
    ...(b.complaints ?? []).map((c) => `Complaint ${c.reference}: ${c.status.replace(/_/g, " ")}${c.revisit ? `, revisit ${c.revisit}` : ""}`),
    `${appUrl}${b.link}`,
  ].filter(Boolean).join("\n")).join("\n\n");
}

export const say = {
  menu: (linked: boolean) => `Tap & Toggle automated assistant. Send:\n\n*BOOK* to book a visit\n*PRICES* for the rate card\n${linked ? "*STATUS* for your bookings\n*CANCEL <booking no.> <reason>*\n*COMPLAINT <booking no.> <what went wrong>*\n" : ""}*HUMAN* to talk to a person\n*STOP* to end this chat${linked ? "" : "\n\nTo see your bookings here, open Account in the app and tap Connect WhatsApp."}`,
  linkFirst: (appUrl: string) => `I need to know which account is yours first. Sign in at ${appUrl}/app/account and tap Connect WhatsApp.`,
  linked: "Connected. You can now ask about your bookings here. Send STATUS to see them.",
  badCode: "That code didn't work. Codes last 10 minutes and work once. Make a new one from Account in the app.",
  stopped: "You won't get any more replies here. Send START to chat again.",
  started: "Welcome back. Send MENU to see what I can do.",
  human: "I've passed this chat to our team. A person will reply here. We aim to respond within 48–72 hours.",
  danger: "If you smell gas, see sparks or fire, or someone is hurt: move to safety and call 112 now.",
  slow: "That's a lot of messages at once. Give me a few minutes, or send HUMAN to talk to a person.",
  book: (appUrl: string) => `Book here: ${appUrl}/app/book\nYour request is sent only when you confirm it on that page. Our team then checks it.`,
  prices: (appUrl: string, visit: number) => `Rate card: ${appUrl}/#services${visit > 0 ? `\nA ${money(visit)} visit charge is paid by UPI after we approve your request.` : ""}`,
  nothingPending: "There's nothing waiting for a yes. Send MENU to see what I can do.",
  dropped: "Okay, I won't do that.",
  unsafe: (appUrl: string) => `I can't confirm that from here. Check ${appUrl}/app for the latest, or send HUMAN to talk to a person.`,
  ask: (action: "cancel" | "complaint", ref: string) => (action === "cancel" ? `Cancel booking ${ref}? Reply YES within 10 minutes to confirm, or NO to keep it.` : `Send this complaint about ${ref} to our team? Reply YES within 10 minutes to confirm, or NO.`),
  done: (r: { action?: string; reference?: string }) => (r.action === "cancel" ? `Booking ${r.reference} is cancelled.` : `Complaint ${r.reference} is with our team. You can follow it in the app.`),
};

/** What the backend actually returned while this reply was being written. */
export type Evidence = { bookings: ChatBooking[]; /** Every tool result and the customer's own message, as text. */ text: string; appUrl: string };

const ON_SITE = ["arrived", "awaiting_approval", "in_progress", "work_completed", "closed"];
const HAS_PRO = ["assigned", "on_the_way", ...ON_SITE];
const BE = "(?:is|are|was|were|has been|have been|has|have|been|'s|got|now)\\s+(?:now |already |successfully |just |all )?";
/** A claim about the customer's booking, and what must be true in the backend's answer for it to be said. */
const CLAIMS: { re: RegExp; ok: (b: ChatBooking) => boolean }[] = [
  { re: new RegExp(`\\b(?:booking|visit|appointment|service|you)\\b[^.!?\\n]{0,40}(?:${BE})(?:booked|confirmed|scheduled)\\b`, "gi"), ok: (b) => !["open", "cancelled"].includes(b.status) },
  { re: new RegExp(`(?:${BE})(?:been )?assigned\\b`, "gi"), ok: (b) => HAS_PRO.includes(b.status) && !!b.technician },
  { re: /\b(?:is|are|'s) (?:now |already )?(?:on (?:the|their|his|her) way|en route)\b/gi, ok: (b) => b.status === "on_the_way" },
  { re: /\b(?:has|have|'s|already|just) (?:already |just )?(?:arrived|reached)\b/gi, ok: (b) => ON_SITE.includes(b.status) },
  { re: new RegExp(`\\bestimate\\b[^.!?\\n]{0,30}(?:${BE})(?:approved|accepted)\\b`, "gi"), ok: (b) => !b.pending_estimate && ["in_progress", "work_completed", "closed"].includes(b.status) },
  { re: new RegExp(`(?:\\bpayment\\b[^.!?\\n]{0,30}(?:${BE})(?:received|confirmed|successful|completed?)|(?:${BE})(?:fully )?paid)\\b`, "gi"), ok: (b) => (b.payment?.paid ?? 0) > 0 || b.visit_charge?.status === "paid" },
  { re: new RegExp(`(?:\\brefund\\b[^.!?\\n]{0,40}(?:${BE})(?:processed|completed?|issued|sent|credited|approved)|(?:${BE})refunded)\\b`, "gi"), ok: (b) => (b.payment?.refunded ?? 0) > 0 || (b.online_refunds ?? []).some((r) => r.status === "processed") },
  { re: new RegExp(`(?:${BE})cancell?ed\\b`, "gi"), ok: (b) => b.status === "cancelled" },
  { re: new RegExp(`\\bcomplaint\\b[^.!?\\n]{0,40}(?:${BE})(?:raised|registered|logged|filed|submitted|resolved)\\b`, "gi"), ok: (b) => (b.complaints ?? []).length > 0 },
];
/** The assistant itself never carries anything out, so it may never say it did. */
const DID_IT = /\b(?:I|we)(?:'ve| have)?(?: just| already| now| successfully)* (?:booked|confirmed|cancell?ed|assigned|refunded|approved|raised|registered|filed|submitted|scheduled|rescheduled|processed|paid|sent (?:a|the|your) (?:pro|technician))\b/i;
/** "once it is assigned", "not yet confirmed": describes a condition, not a fact. No comma may come between. */
const NOT_A_FACT = /(?:\b(?:once|when|if|after|until|before|unless|whether|will|can|only)\b[^,;:.!?\n]*|(?:\bnot|n't|\bnever|\bno)(?: \w+){0,3} ?)$/i;

const REF = /\b[A-Z]{2,5}-?\d[\dA-Z-]{3,}\b/g;
const AMOUNT = /(?:₹|\bRs\.?|\bINR)\s*([\d,]+(?:\.\d+)?)/gi;

/** Null when the reply is safe to send, otherwise why it is not. */
export function checkReply(reply: string, ev: Evidence): string | null {
  const text = reply.replace(/[’‘]/g, "'").replace(/[*_~]/g, "");
  if (!text.trim()) return "empty";
  if (DID_IT.test(text)) return "claims to have done something";

  const known = ev.text.toUpperCase();
  const refs = Array.from(new Set(text.match(REF) ?? []));
  for (const r of refs) if (!known.includes(r)) return `unknown reference ${r}`;

  const amounts = new Set(Array.from(ev.text.matchAll(/\d[\d,]*(?:\.\d+)?/g), (m) => Number(m[0].replace(/,/g, ""))));
  for (const m of text.matchAll(AMOUNT)) if (!amounts.has(Number(m[1].replace(/,/g, "")))) return `unknown amount ${m[0]}`;

  const origin = new URL(ev.appUrl).origin;
  for (const u of text.match(/https?:\/\/[^\s)>\]]+/gi) ?? []) {
    try {
      if (new URL(u).origin !== origin) return "outside link";
    } catch {
      return "bad link";
    }
  }

  const named = ev.bookings.filter((b) => refs.includes(b.reference.toUpperCase()));
  // With several bookings and none named, nobody can tell which one a claim is about.
  const about = named.length ? named : ev.bookings.length === 1 ? ev.bookings : [];
  for (const c of CLAIMS) {
    for (const m of text.matchAll(c.re)) {
      if (NOT_A_FACT.test(text.slice(Math.max(0, m.index - 80), m.index)) || /\b(?:not|n't|never|once|when|if|until|will|can)\b/i.test(m[0])) continue;
      if (/^[^.!\n]*\?/.test(text.slice(m.index + m[0].length))) continue;
      if (!about.length || !about.every(c.ok)) return `unsupported claim "${m[0].trim()}"`;
    }
  }
  return null;
}
