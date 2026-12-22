import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseWhatsAppWebhook, sameSecret, verifyMetaSignature } from "@/lib/whatsapp/cloud";
import { answerWaiting, whatsappConfig } from "@/lib/whatsapp/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY = 512 * 1024;

/** Meta's one-time check when the webhook is set up. */
export function GET(req: Request) {
  const cfg = whatsappConfig();
  if (!cfg) return new NextResponse("not configured", { status: 503 });
  const q = new URL(req.url).searchParams;
  const challenge = q.get("hub.challenge") ?? "";
  if (q.get("hub.mode") !== "subscribe" || !sameSecret(q.get("hub.verify_token"), cfg.verifyToken) || !/^[\w-]{1,200}$/.test(challenge)) return new NextResponse("forbidden", { status: 403 });
  return new NextResponse(challenge, { headers: { "Content-Type": "text/plain" } });
}

/** Messages and delivery receipts. Stored first, then answered; anything left over is picked up by the scheduled worker. */
export async function POST(req: Request) {
  const cfg = whatsappConfig();
  if (!cfg) return NextResponse.json({ error: "not configured" }, { status: 503 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return NextResponse.json({ error: "too large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "too large" }, { status: 413 });
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), cfg.appSecret)) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  const event = parseWhatsAppWebhook(raw, cfg.phoneNumberId);
  if (!event) return NextResponse.json({ error: "bad payload" }, { status: 400 });

  const db = createAdminClient();
  for (const s of event.statuses) {
    const { error } = await db.rpc("tt_wa_status", { p_message_id: s.id, p_status: s.status, p_error: s.error });
    if (error) return NextResponse.json({ error: "try again" }, { status: 500 });
  }
  for (const m of event.messages) {
    const { error } = await db.rpc("tt_wa_receive", { p_wa_id: m.waId, p_message_id: m.id, p_body: m.text });
    if (error) {
      console.error("[webhooks/whatsapp] store", error.message);
      return NextResponse.json({ error: "try again" }, { status: 500 });
    }
  }
  const until = Date.now() + 45_000;
  for (const waId of Array.from(new Set(event.messages.map((m) => m.waId)))) {
    try {
      await answerWaiting({ waId, budgetMs: until - Date.now() });
    } catch (e) {
      console.error("[webhooks/whatsapp]", e instanceof Error ? e.message : e);
    }
  }
  return NextResponse.json({ ok: true });
}
