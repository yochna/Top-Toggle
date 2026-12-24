/**
 * Suggestions for the admin dashboard, worked out from admin_insights().
 * Plain rules on real counts: every line says what it is based on, and a rule
 * stays silent until it has enough bookings to mean something. Nothing here
 * changes a price or a setting. That stays with a person.
 */
export type InsightData = {
  from: string; to: string; days: number; bookings: number; previous: number; urgent: number; completed: number;
  cancelled_waiting: number; cancelled_approved: number; rejected: number; missed: number; approve_minutes: number | null; approved: number;
  payments_refused: number; payments_checked: number; visit_charge: number; urgent_charge: number;
  per_day: { day: string; n: number }[]; weekdays: { day: number; n: number; of: number }[]; hours: { hour: number; n: number }[]; full_slots: number;
  categories: { name: string; n: number; previous: number; urgent: number; cancelled: number; pros: number; complaints: number; ratings: number; rating: number | null; low_ratings: number; estimates: number; estimates_refused: number; revenue: number | null }[];
  areas: { pincode: string; area: string; n: number; pros: number }[];
  feedback: Partial<Record<"problem" | "suggestion" | "experience" | "support", number>>;
  ratings: number; rating: number | null; low_ratings: number; complaints: number; complaints_previous: number;
  revenue: number | null; revenue_previous: number | null;
};
export type InsightKind = "act" | "price" | "watch" | "good";
export type Insight = { id: string; kind: InsightKind; title: string; why: string; suggestion?: string };

/** Fewer bookings than this and percentages are noise. */
export const MIN_BOOKINGS = 20;
const MIN_GROUP = 8;
const DAY = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const hour = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const money = (n: number) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n)}`;
const RANK: Record<InsightKind, number> = { act: 0, price: 1, watch: 2, good: 3 };

export function buildInsights(d: InsightData): Insight[] {
  const out: Insight[] = [];
  const add = (id: string, kind: InsightKind, title: string, why: string, suggestion?: string) => out.push({ id, kind, title, why, suggestion });

  // These are facts about the service itself, so they hold with any number of bookings.
  for (const c of d.categories) {
    if (c.n > 0 && c.pros === 0) add(`none:${c.name}`, "act", `No approved Pro does ${c.name}`, `${many(c.n, "request")} came in for it in this period.`, "Ask your societies to approve a Pro for this work, or pause the service.");
  }
  for (const a of d.areas) if (a.n >= 3 && a.pros === 0) add(`area:${a.pincode}`, "act", `No approved Pro covers ${a.area}`, `${many(a.n, "request")} from ${a.pincode} in this period.`, "Find a Pro there, or ask a nearby Pro to add this pincode.");
  if (d.full_slots >= 3) add("full", "act", `${d.full_slots} time slots are full in the next 7 days`, "Customers can't choose them.", "Raise the jobs per slot in Settings, but only if enough Pros are free then.");

  if (d.bookings < MIN_BOOKINGS) return out.sort((a, b) => RANK[a.kind] - RANK[b.kind]);

  const wd = d.weekdays.filter((w) => w.of >= 2).map((w) => ({ ...w, avg: w.n / w.of }));
  const mean = d.bookings / d.days;
  const top = [...wd].sort((a, b) => b.avg - a.avg)[0];
  // One busy Friday isn't a pattern: requests must have come in on three of them.
  const seen = top ? d.per_day.filter((p) => p.n > 0 && (new Date(`${p.day}T00:00:00Z`).getUTCDay() || 7) === top.day).length : 0;
  if (top && seen >= 3 && top.n >= MIN_GROUP && top.avg >= mean * 1.3) add("weekday", "watch", `${DAY[top.day]} is your busiest day`, `${top.avg.toFixed(1)} requests on an average ${DAY[top.day]} against ${mean.toFixed(1)} on an average day.`, `Have more Pros on duty on ${DAY[top.day]}s.`);

  const hoursTotal = d.hours.reduce((n, h) => n + h.n, 0);
  const peak = [...d.hours].sort((a, b) => b.n - a.n)[0];
  if (peak && peak.n >= MIN_GROUP && pct(peak.n, hoursTotal) >= 20) add("hour", "watch", `Most people want a visit around ${hour(peak.hour)}`, `${peak.n} of ${hoursTotal} booked visits (${pct(peak.n, hoursTotal)}%).`, "Keep Pros free at that time.");

  for (const c of d.categories) {
    if (c.previous >= MIN_GROUP && c.n >= c.previous * 1.4) add(`grow:${c.name}`, "good", `${c.name} is growing`, `${c.n} requests, up from ${c.previous} in the period before.`);
    if (c.previous >= MIN_GROUP && c.n <= c.previous * 0.6) add(`drop:${c.name}`, "watch", `${c.name} is slowing down`, `${c.n} requests, down from ${c.previous} in the period before.`);
    if (c.pros > 0 && c.n >= MIN_GROUP && c.n / c.pros / (d.days / 7) >= 12) add(`short:${c.name}`, "act", `${c.name} needs more Pros`, `${c.n} requests for ${many(c.pros, "approved Pro")}, about ${Math.round(c.n / c.pros / (d.days / 7))} each per week.`, "Ask your societies for another Pro.");
    if (c.n >= MIN_GROUP && pct(c.cancelled, c.n) >= 25) add(`cancel:${c.name}`, "watch", `Many ${c.name} requests are cancelled`, `${c.cancelled} of ${c.n} (${pct(c.cancelled, c.n)}%).`, "Read the reasons on those jobs.");
    if (c.ratings >= MIN_GROUP && pct(c.low_ratings, c.ratings) >= 20) add(`low:${c.name}`, "act", `${c.name} gets too many low ratings`, `${c.low_ratings} of ${c.ratings} ratings were 3 stars or lower.`, "Read what customers wrote and speak to those Pros.");
    if (c.n >= MIN_GROUP && c.complaints >= 3 && pct(c.complaints, c.n) >= 10) add(`complaint:${c.name}`, "act", `${c.name} has a lot of complaints`, `${c.complaints} complaints for ${c.n} requests.`, "Look for the same Pro or the same problem coming up.");
    if (c.estimates >= MIN_GROUP && pct(c.estimates_refused, c.estimates) >= 35) add(`estimate:${c.name}`, "price", `Customers often refuse ${c.name} estimates`, `${c.estimates_refused} of ${c.estimates} estimates (${pct(c.estimates_refused, c.estimates)}%).`, "Check whether the prices for this work are too high. Nothing changes unless you change it.");
  }

  const urgentShare = pct(d.urgent, d.bookings);
  if (d.urgent >= MIN_GROUP && urgentShare >= 25) add("urgent", "price", `${urgentShare}% of requests are urgent`, `${d.urgent} of ${d.bookings}, at ${money(d.urgent_charge)} each instead of ${money(d.visit_charge)}.`, "Keep a Pro free for urgent jobs. If urgent visits run late, review the urgent charge. Nothing changes unless you change it.");
  if (d.approved >= MIN_GROUP && (d.approve_minutes ?? 0) > 60) add("slow", "act", "Requests wait a long time for approval", `Half of them waited more than ${d.approve_minutes! >= 120 ? `${Math.round(d.approve_minutes! / 60)} hours` : `${d.approve_minutes} minutes`}.`, "Approve sooner: people cancel while they wait.");
  if (d.cancelled_waiting >= 5 && pct(d.cancelled_waiting, d.bookings) >= 15) add("cancel-wait", "act", "People cancel while waiting for approval", `${d.cancelled_waiting} of ${d.bookings} requests (${pct(d.cancelled_waiting, d.bookings)}%).`, "Approve requests faster.");
  if (d.missed >= 3) add("missed", "act", `${d.missed} visits passed their time without a Pro setting off`, "The customer was told to pick a new time.", "Check that the Pros you choose are on duty.");
  if (d.payments_checked >= MIN_GROUP && pct(d.payments_refused, d.payments_checked) >= 20) add("payments", "watch", "Many visit payments could not be found", `${d.payments_refused} of ${d.payments_checked} checked payments.`, "Check that the UPI ID in Settings is right.");
  if (d.complaints >= 5 && d.complaints >= d.complaints_previous * 1.5) add("complaints", "watch", "Complaints are rising", `${d.complaints} in this period, ${d.complaints_previous} in the one before.`);
  const problems = d.feedback.problem ?? 0;
  if (problems >= 5) add("problems", "watch", `${problems} people reported a problem with the website`, "From the feedback form.", "Read them under Feedback.");
  if (d.ratings >= MIN_GROUP && (d.rating ?? 0) >= 4.5) add("rated", "good", `Customers rate visits ${d.rating} out of 5`, `From ${d.ratings} ratings.`);
  if (d.revenue !== null && (d.revenue_previous ?? 0) > 0) {
    const change = pct(d.revenue - d.revenue_previous!, d.revenue_previous!);
    if (Math.abs(change) >= 25) add("revenue", change > 0 ? "good" : "watch", `Money collected is ${change > 0 ? "up" : "down"} ${Math.abs(change)}%`, `${money(d.revenue)} against ${money(d.revenue_previous!)} in the period before.`);
  }
  return out.sort((a, b) => RANK[a.kind] - RANK[b.kind]);
}
