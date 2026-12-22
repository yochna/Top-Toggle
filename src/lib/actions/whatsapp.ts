"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/authorize";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { rateLimit } from "@/lib/rate-limit";
import { deliver, whatsappConfig } from "@/lib/whatsapp/service";

/** A one-time code the signed-in person sends from their own WhatsApp to prove both accounts are theirs. */
export async function createWhatsAppCode(): Promise<ActionResult<{ code: string }>> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  if (!(await rateLimit(`wa-code:${a.ctx.userId}`, 5, 60 * 60_000))) return fail("Too many codes. Try again in an hour.");
  const { data, error } = await (await createClient()).rpc("create_whatsapp_link_code");
  if (error) return fromDbError(error, "Could not make a code.");
  return { ok: true, data: { code: data as string } };
}

export async function disconnectWhatsApp(): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const { error } = await (await createClient()).rpc("unlink_whatsapp");
  if (error) return fromDbError(error, "Could not disconnect.");
  revalidatePath("/app/account");
  return { ok: true, message: "WhatsApp disconnected." };
}

const waId = z.string().regex(/^[1-9]\d{7,14}$/, "Unknown conversation");
const replySchema = z.object({ waId, body: z.string().trim().min(1, "Write a reply").max(2000) });

export async function replyOnWhatsApp(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["support.chat"] });
  if (!a.ok) return fail(a.error);
  const p = replySchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const cfg = whatsappConfig();
  if (!cfg) return fail("WhatsApp is not configured.");
  const { data: c, error } = await createAdminClient().from("whatsapp_contacts").select("last_inbound_at, opted_out_at").eq("wa_id", p.data.waId).maybeSingle();
  if (error || !c) return fail("Conversation not found.");
  if (c.opted_out_at) return fail("This person sent STOP. You can't message them until they send START.");
  if (!c.last_inbound_at || Date.now() - new Date(c.last_inbound_at).getTime() > 24 * 60 * 60_000) return fail("WhatsApp allows replies only within 24 hours of the customer's last message. Call them instead.");
  // Take the chat over first, so the assistant doesn't answer over the top.
  const h = await (await createClient()).rpc("set_whatsapp_handoff", { p_wa_id: p.data.waId, p_human: true });
  if (h.error) return fromDbError(h.error);
  const r = await deliver(cfg, p.data.waId, p.data.body, { sender: "staff", staffId: a.ctx.userId });
  revalidatePath("/admin/whatsapp");
  return r.ok ? { ok: true, message: "Sent." } : fail("WhatsApp didn't accept the message. Try again.");
}

export async function setWhatsAppHandoff(id: string, human: boolean): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["support.chat"] });
  if (!a.ok) return fail(a.error);
  if (!waId.safeParse(id).success) return fail("Unknown conversation.");
  const { error } = await (await createClient()).rpc("set_whatsapp_handoff", { p_wa_id: id, p_human: human });
  if (error) return fromDbError(error);
  revalidatePath("/admin/whatsapp");
  return { ok: true, message: human ? "You're handling this chat." : "Handed back to the assistant." };
}
