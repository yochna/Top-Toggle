import { NextResponse } from "next/server";
import { z } from "zod";
import { getContext } from "@/lib/auth/context";
import { getCatalogue, getServedAreas } from "@/lib/catalogue";
import { answerTopic, REPLY_TIME, describeJobs, isDanger, matchTopic, NOT_SURE, START_TOPICS, TOPICS, type Facts, type HelpAnswer, type Topic } from "@/lib/help/answers";
import { helpContextSchema, type HelpContext } from "@/lib/help/context";
import { redact } from "@/lib/help/redact";
import { answerScreen, describeScreen, nextFor } from "@/lib/help/screen";
import { submitFeedback } from "@/lib/feedback";
import { askGemini, geminiConfigured } from "@/lib/help/gemini";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { publicVisitCharges } from "@/lib/visit-fee";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";
import { aiConfigured, answerWithAi } from "@/lib/whatsapp/assistant";
import { say, type ChatBooking } from "@/lib/whatsapp/replies";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const topics = Object.keys(TOPICS) as [Topic, ...Topic[]];
const body = z.union([
  z.object({ topic: z.enum(topics) }),
  z.object({ person: z.string().trim().min(1).max(500) }),
  z.object({ message: z.string().trim().min(1).max(500), history: z.array(z.object({ sender: z.enum(["customer", "assistant"]), body: z.string().max(1500) })).max(10).default([]), context: helpContextSchema.nullish().catch(null) }),
]);

const DAY = 24 * 60 * 60_000;
const AI_PER_CUSTOMER = 40, AI_PER_VISITOR = 10; // a day
const AI_TOTAL = 2000; // a day, shared with WhatsApp: a ceiling on spend

/** The help chat. Topics and lookups are free; AI answers free text when a key is set: Anthropic's if there is one, or Gemini's free plan. */
export async function POST(req: Request) {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return NextResponse.json({ error: "not allowed" }, { status: 403 });
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Write a shorter message." }, { status: 400 });
  const ctx = await getContext();
  const who = ctx ? `u:${ctx.userId}` : `ip:${await clientIp()}`;
  if (!(await rateLimit(`help:${who}`, 40, 10 * 60_000))) return NextResponse.json({ error: "That's a lot of messages at once. Try again in a few minutes." }, { status: 429 });

  const reply = (a: HelpAnswer) => NextResponse.json(a);
  try {
    const contact = (a: HelpAnswer): HelpAnswer => {
      const wa = waMeLink(dispatchWhatsAppNumber(), "Hi Tap & Toggle, I need help with a booking.");
      return { ...a, links: [...(a.links ?? []), ...(wa ? [{ href: wa, label: "WhatsApp support" }] : [])] };
    };
    const leaveMessage = { links: [{ href: "/#feedback", label: "Leave a message" }] };
    /** One support request with a reference, in the same place as every other message to us. */
    const toPerson = async (message: string, before = ""): Promise<HelpAnswer> => {
      if (!ctx) return contact({ text: `${before}Our team can help with that. ${REPLY_TIME}`, ...leaveMessage });
      const r = await submitFeedback({ userId: ctx.userId, kind: "support", message: message.length < 10 ? `Help chat: ${message}` : message, page: "Help chat" });
      return contact(r.ok
        ? { text: `${before}Our team has your message. Your reference is ${r.reference}. ${REPLY_TIME}`, links: [{ href: "/app/support", label: "My requests" }] }
        : { text: `${before}${r.error}`, ...leaveMessage });
    };
    const danger = (d: boolean) => (d ? `${say.danger}\n\n` : "");
    /** The booking open on their screen, if it is theirs. */
    const openJob = async (c: HelpContext | null | undefined): Promise<ChatBooking | null> => {
      if (c?.screen !== "job" || !ctx || !hasServiceRole()) return null;
      const { data: b } = await (await createClient()).from("bookings").select("reference").eq("id", c.bookingId).eq("customer_id", ctx.userId).maybeSingle();
      if (!b) return null;
      const { data } = await createAdminClient().rpc("tt_wa_bookings", { p_user_id: ctx.userId, p_reference: b.reference });
      return ((data ?? []) as ChatBooking[])[0] ?? null;
    };
    const aboutJob = (b: ChatBooking): HelpAnswer => ({ text: `${describeJobs([b]).text.replace(/^Nothing is in progress\. Your last job:\n/, "")}\n\n${nextFor(b)}`, topics: ["code", "change", "person"] });
    const topic = async (t: Topic): Promise<HelpAnswer> => {
      if (t === "status") {
        if (!ctx || !hasServiceRole()) return { text: "Sign in to see your jobs.", links: [{ href: "/login?next=/app/jobs", label: "Sign in" }] };
        // The account comes from the session, never from the message.
        const { data, error } = await createAdminClient().rpc("tt_wa_bookings", { p_user_id: ctx.userId, p_reference: null });
        if (error) throw new Error(error.message);
        return describeJobs((data ?? []) as ChatBooking[]);
      }
      const [cats, areas, visit] = await Promise.all([getCatalogue(), getServedAreas(), publicVisitCharges()]);
      const facts: Facts = { signedIn: !!ctx, visit: visit.standard, urgent: visit.urgent, areas: Array.from(new Set(areas.map((a) => a.area))), services: cats.map((c) => c.name) };
      const a = answerTopic(t, facts);
      return t === "person" ? contact(a) : a;
    };

    const input = p.data;
    if ("topic" in input) return reply(await topic(input.topic));
    if ("person" in input) return reply(await toPerson(input.person, danger(isDanger(input.person))));
    if (isDanger(input.message)) return reply(await toPerson(input.message, danger(true)));

    const context = input.context;
    const job = await openJob(context);
    // The state of their own booking always comes from our database, never from an AI.
    const live = async () => (job ? aboutJob(job) : topic("status"));
    if (job && /\b(next|now|status|happen\w*|waiting|where|when|what (do|should) i)\b/i.test(input.message)) return reply(aboutJob(job));
    const screen = context?.screen === "booking" ? context : null;

    const paid = aiConfigured();
    if ((paid || geminiConfigured()) && hasServiceRole() && (await rateLimit(`help-ai:${who}`, ctx ? AI_PER_CUSTOMER : AI_PER_VISITOR, DAY)) && (await rateLimit("wa-ai:all", AI_TOTAL, DAY))) {
      if (!paid) {
        const a = await askGemini(input.message, input.history.filter((h) => h.sender === "customer").map((h) => h.body), screen ? describeScreen(screen, redact) : job ? "They have one of their own bookings open. For anything about it, call show_my_jobs." : undefined);
        if (a.kind === "reply") return reply({ text: a.text });
        if (a.kind === "jobs") return reply(await live());
        if (a.kind === "person") return reply(await toPerson(input.message, danger(a.danger)));
      } else {
        const a = await answerWithAi({ channel: "web", waId: "", userId: ctx?.userId ?? null, body: input.message, history: input.history, screen: screen ? describeScreen(screen) : job ? `They have booking ${job.reference} open.` : undefined });
        if (a.kind === "reply") return reply({ text: a.text });
        if (a.kind === "escalate") return reply(await toPerson(input.message, danger(a.danger)));
      }
    }
    if (screen) {
      const [cats, visit] = await Promise.all([getCatalogue(), publicVisitCharges()]);
      const a = answerScreen(input.message, screen, { ...visit, services: cats.map((c) => ({ name: c.name, issues: c.subs.filter((s) => !s.isOther).map((s) => s.name) })) });
      if (a) return reply(a);
    }
    const t = matchTopic(input.message);
    return reply(t === "status" ? await live() : t ? await topic(t) : { text: NOT_SURE, topics: START_TOPICS[ctx ? "customer" : "visitor"] });
  } catch (e) {
    console.error("[help]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't get an answer. Try again." }, { status: 500 });
  }
}
