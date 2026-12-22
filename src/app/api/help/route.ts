import { NextResponse } from "next/server";
import { z } from "zod";
import { getContext } from "@/lib/auth/context";
import { getCatalogue, getServedAreas } from "@/lib/catalogue";
import { getPublicSettings } from "@/lib/customer";
import { answerTopic, describeJobs, isDanger, matchTopic, NOT_SURE, START_TOPICS, TOPICS, type Facts, type HelpAnswer, type Topic } from "@/lib/help/answers";
import { askGemini, geminiConfigured } from "@/lib/help/gemini";
import { deliverAlertsSoon } from "@/lib/push/worker";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { publicVisitCharge } from "@/lib/visit-fee";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";
import { aiConfigured, answerWithAi } from "@/lib/whatsapp/assistant";
import { say, type ChatBooking } from "@/lib/whatsapp/replies";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const topics = Object.keys(TOPICS) as [Topic, ...Topic[]];
const body = z.union([
  z.object({ topic: z.enum(topics) }),
  z.object({ person: z.string().trim().min(1).max(500) }),
  z.object({ message: z.string().trim().min(1).max(500), history: z.array(z.object({ sender: z.enum(["customer", "assistant"]), body: z.string().max(1500) })).max(10).default([]) }),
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
    const contact = async (a: HelpAnswer): Promise<HelpAnswer> => {
      const s = await getPublicSettings();
      const wa = waMeLink(dispatchWhatsAppNumber(), "Hi Tap & Toggle, I need help with a booking.");
      return { ...a, links: [...(a.links ?? []), ...(wa ? [{ href: wa, label: "WhatsApp" }] : []), ...(s.supportPhone ? [{ href: `tel:${s.supportPhone}`, label: `Call ${s.supportPhone}` }] : []), ...(s.supportEmail ? [{ href: `mailto:${s.supportEmail}`, label: "Email us" }] : [])] };
    };
    const toPerson = async (message: string, before = ""): Promise<HelpAnswer> => {
      const { error } = await (await createClient()).rpc("ask_for_person", { p_message: message });
      if (error && error.code !== "P0001") {
        console.error("[help] person", error.code, error.message);
        return contact({ text: `${before}I couldn't pass that on. Please contact us directly.` });
      }
      deliverAlertsSoon();
      return contact({ text: before + (error ? error.message : "Our team has your message and will contact you on the phone number or email from your job.") });
    };
    const topic = async (t: Topic): Promise<HelpAnswer> => {
      if (t === "status") {
        if (!ctx || !hasServiceRole()) return { text: "Sign in to see your jobs.", links: [{ href: "/login?next=/app/jobs", label: "Sign in" }] };
        // The account comes from the session, never from the message.
        const { data, error } = await createAdminClient().rpc("tt_wa_bookings", { p_user_id: ctx.userId, p_reference: null });
        if (error) throw new Error(error.message);
        return describeJobs((data ?? []) as ChatBooking[]);
      }
      const [cats, areas, visit] = await Promise.all([getCatalogue(), getServedAreas(), publicVisitCharge()]);
      const facts: Facts = { signedIn: !!ctx, visit, areas: Array.from(new Set(areas.map((a) => a.area))), services: cats.map((c) => c.name) };
      const a = answerTopic(t, facts);
      return t === "person" ? contact(a) : a;
    };

    const input = p.data;
    if ("topic" in input) return reply(await topic(input.topic));
    if ("person" in input) return reply(ctx ? await toPerson(input.person, isDanger(input.person) ? `${say.danger}\n\n` : "") : await topic("person"));
    if (isDanger(input.message)) return reply(ctx ? await toPerson(input.message, `${say.danger}\n\n`) : await contact({ text: say.danger }));

    const paid = aiConfigured();
    if ((paid || geminiConfigured()) && hasServiceRole() && (await rateLimit(`help-ai:${who}`, ctx ? AI_PER_CUSTOMER : AI_PER_VISITOR, DAY)) && (await rateLimit("wa-ai:all", AI_TOTAL, DAY))) {
      if (!paid) {
        const a = await askGemini(input.message, input.history.filter((h) => h.sender === "customer").map((h) => h.body));
        if (a.kind === "reply") return reply({ text: a.text });
        if (a.kind === "jobs") return reply(await topic("status"));
        if (a.kind === "person") return reply(ctx ? await toPerson(input.message, a.danger ? `${say.danger}\n\n` : "") : await contact({ text: `${a.danger ? `${say.danger}\n\n` : ""}Our team can help with that.` }));
      }
      const a = !paid ? { kind: "fallback" as const } : await answerWithAi({ channel: "web", waId: "", userId: ctx?.userId ?? null, body: input.message, history: input.history });
      if (a.kind === "reply") return reply({ text: a.text });
      if (a.kind === "escalate") return reply(ctx ? await toPerson(input.message, a.danger ? `${say.danger}\n\n` : "") : await contact({ text: `${a.danger ? `${say.danger}\n\n` : ""}Our team can help with that.` }));
    }
    const t = matchTopic(input.message);
    return reply(t ? await topic(t) : { text: NOT_SURE, topics: START_TOPICS[ctx ? "customer" : "visitor"] });
  } catch (e) {
    console.error("[help]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't get an answer. Try again." }, { status: 500 });
  }
}
