import "server-only";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { publicEnv } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { publicVisitCharges } from "@/lib/visit-fee";
import { aiConfigured, answerWithAi } from "./assistant";
import { readWhatsAppConfig, sendWhatsAppText, type WhatsAppConfig } from "./cloud";
import { describeBookings, parseCommand, say, type ChatBooking } from "./replies";

export function whatsappConfig(): WhatsAppConfig | null {
  return hasServiceRole() ? readWhatsAppConfig(process.env) : null;
}

/** Sends one message and keeps a record of it either way. */
export async function deliver(cfg: WhatsAppConfig, waId: string, body: string, by: { sender: "assistant" | "system" | "staff"; staffId?: string }) {
  const r = await sendWhatsAppText(cfg, waId, body);
  const { error } = await createAdminClient().from("whatsapp_messages").insert({
    wa_message_id: r.ok ? r.id : null, wa_id: waId, direction: "out", sender: by.sender, body: body.slice(0, 4096), status: r.ok ? "sent" : "failed", staff_id: by.staffId ?? null, error: r.ok ? null : r.error,
  });
  if (error) console.error("[whatsapp] record", error.message);
  return r;
}

type Claimed = {
  id: number; wa_id: string; body: string; attempt: number; user_id: string | null; opted_out: boolean; human: boolean; pending: unknown;
  recent_count: number; day_count: number; history: { sender: string; body: string }[];
};
const RECENT_LIMIT = 20; // messages in 10 minutes
const DAY_LIMIT = 120;
const AI_DAY_LIMIT = 40; // AI replies per person
const AI_TOTAL_LIMIT = 2000; // AI replies per day, everyone: a ceiling on spend

type Out = { text: string; sender: "assistant" | "system" } | null;

async function decide(m: Claimed): Promise<Out> {
  const db = createAdminClient();
  const appUrl = publicEnv.appUrl();
  const sys = (text: string): Out => ({ text, sender: "system" });
  const call = async <T,>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as T;
  };
  const person = async (reason: string) => {
    await call("tt_wa_escalate", { p_wa_id: m.wa_id, p_reason: reason });
    return sys(say.human);
  };
  const cmd = parseCommand(m.body);

  // Opting out always works, whatever state the chat is in.
  if (cmd?.type === "stop") { await call("tt_wa_set_opt", { p_wa_id: m.wa_id, p_in: false }); return m.opted_out ? null : sys(say.stopped); }
  if (cmd?.type === "start") { await call("tt_wa_set_opt", { p_wa_id: m.wa_id, p_in: true }); return sys(say.started); }
  if (m.opted_out) return null;
  if (m.day_count > DAY_LIMIT) return null;
  if (m.recent_count > RECENT_LIMIT) return m.recent_count === RECENT_LIMIT + 1 ? sys(say.slow) : null;
  if (cmd?.type === "link") return sys((await call<boolean>("tt_wa_link", { p_wa_id: m.wa_id, p_code: cmd.code })) ? say.linked : say.badCode);
  if (m.human) return null; // a person is handling this chat
  if (cmd?.type === "human") return person("Asked for a person");

  if (cmd?.type === "yes" || cmd?.type === "no") {
    if (m.pending && cmd.type === "no") {
      const { error } = await db.from("whatsapp_contacts").update({ pending_action: null }).eq("wa_id", m.wa_id);
      if (error) throw new Error(error.message);
      return sys(say.dropped);
    }
    if (m.pending) {
      const r = await call<{ ok: boolean; action?: string; reference?: string; message?: string }>("tt_wa_confirm", { p_wa_id: m.wa_id });
      return sys(r.ok ? say.done(r) : r.message ?? say.nothingPending);
    }
    if (!aiConfigured()) return sys(say.nothingPending);
  }

  if (cmd?.type === "menu") return sys(say.menu(!!m.user_id));
  if (cmd?.type === "book") return sys(say.book(appUrl));
  if (cmd?.type === "prices") return sys(say.prices(appUrl, (await publicVisitCharges()).standard));
  if (cmd?.type === "status") {
    if (!m.user_id) return sys(say.linkFirst(appUrl));
    return sys(describeBookings(await call<ChatBooking[]>("tt_wa_bookings", { p_user_id: m.user_id, p_reference: null }), appUrl));
  }
  if (cmd?.reference) {
    if (!m.user_id) return sys(say.linkFirst(appUrl));
    const r = await call<{ ok: boolean; reference: string }>("tt_wa_propose", { p_wa_id: m.wa_id, p_action: cmd.type, p_reference: cmd.reference, p_text: cmd.text });
    return sys(r.ok ? say.ask(cmd.type, r.reference) : `I can't do that for ${cmd.reference} here. Check the number with STATUS, or send HUMAN to talk to a person.`);
  }

  if (/^\[[a-z_]+\]$/i.test(m.body)) return sys("I can only read text here. Type your question, or send HUMAN to talk to a person.");
  const day = 24 * 60 * 60_000;
  if (!aiConfigured() || !(await rateLimit(`wa-ai:${m.wa_id}`, AI_DAY_LIMIT, day)) || !(await rateLimit("wa-ai:all", AI_TOTAL_LIMIT, day))) return sys(say.menu(!!m.user_id));
  const a = await answerWithAi({ waId: m.wa_id, userId: m.user_id, body: m.body, history: m.history });
  if (a.kind === "reply") return { text: a.text, sender: "assistant" };
  if (a.kind === "escalate") {
    const out = await person(a.reason);
    return a.danger && out ? { ...out, text: `${say.danger}\n\n${out.text}` } : out;
  }
  return person(`Assistant unavailable (${a.reason})`);
}

/** Answers waiting messages, one at a time, until none are left or time is up. */
export async function answerWaiting(opts: { waId?: string; budgetMs: number }) {
  const cfg = whatsappConfig();
  if (!cfg) return { configured: false as const };
  const db = createAdminClient();
  const until = Date.now() + opts.budgetMs;
  let handled = 0, failed = 0;
  while (Date.now() < until) {
    const { data, error } = await db.rpc("tt_wa_claim", { p_wa_id: opts.waId ?? null });
    if (error) throw new Error(error.message);
    const m = data as Claimed | null;
    if (!m) break;
    try {
      const out = await decide(m);
      if (out) {
        const r = await deliver(cfg, m.wa_id, out.text, { sender: out.sender });
        if (!r.ok) {
          failed++;
          console.error("[whatsapp] send", r.error);
        }
      }
      // Done even if sending failed: deciding again could repeat an action, and staff can see the failed reply.
      const f = await db.rpc("tt_wa_finish", { p_id: m.id });
      if (f.error) throw new Error(f.error.message);
      handled++;
    } catch (e) {
      failed++;
      console.error("[whatsapp] message", m.id, e instanceof Error ? e.message : e);
      if (opts.waId) break; // the lease expires and the scheduled worker tries again
    }
  }
  return { configured: true as const, handled, failed };
}
