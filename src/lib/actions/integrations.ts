"use server";

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { authorize } from "@/lib/auth/authorize";
import { fail, type ActionResult } from "@/lib/actions";
import { paymentsConfig } from "@/lib/payments/service";
import { razorpayClient } from "@/lib/payments/razorpay";
import { whatsappConfig } from "@/lib/whatsapp/service";
import { checkWhatsAppNumber } from "@/lib/whatsapp/cloud";
import { geminiConfigured, testGemini } from "@/lib/help/gemini";
import { aiConfigured } from "@/lib/whatsapp/assistant";

/** Asks each provider whether our keys work. Read-only: takes no money, sends no message. */
export async function testIntegration(which: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["settings.manage"] });
  if (!a.ok) return fail(a.error);
  const p = z.enum(["razorpay", "whatsapp", "ai", "gemini"]).safeParse(which);
  if (!p.success) return fail("Unknown integration.");

  if (p.data === "razorpay") {
    const cfg = paymentsConfig();
    if (!cfg) return fail("Add the Razorpay keys first, then redeploy.");
    const r = await razorpayClient(cfg).ping();
    return r.ok ? { ok: true, message: `Razorpay accepted your ${cfg.mode} keys. Make one payment to check the webhook.` } : fail(`Razorpay refused: ${r.error}`);
  }
  if (p.data === "whatsapp") {
    const cfg = whatsappConfig();
    if (!cfg) return fail("Add all five WhatsApp settings first, then redeploy.");
    const r = await checkWhatsAppNumber(cfg);
    return r.ok ? { ok: true, message: `Connected to ${r.number}. Send it "hi" to check the webhook.` } : fail(`Meta refused: ${r.error}`);
  }
  if (p.data === "gemini") {
    if (!geminiConfigured()) return fail("Add GEMINI_API_KEY first, then redeploy.");
    const r = await testGemini();
    return r.ok ? { ok: true, message: "Gemini answered. Ask the help chat a question to try it." } : fail(r.error);
  }
  if (!aiConfigured()) return fail("Add the AI key and model first, then redeploy.");
  try {
    await new Anthropic({ timeout: 10_000, maxRetries: 0 }).models.retrieve(process.env.WHATSAPP_AI_MODEL as string);
    return { ok: true, message: "The AI key and model work." };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return fail("The AI key was refused. Check ANTHROPIC_API_KEY.");
    if (e instanceof Anthropic.NotFoundError) return fail("That AI model wasn't found. Check WHATSAPP_AI_MODEL.");
    return fail("Couldn't reach the AI service. Try again in a minute.");
  }
}
