"use server";

import { headers } from "next/headers";
import { verifyAdminSession } from "@/lib/auth/adminAuth";
import { rateLimit, getClientKey } from "@/lib/rateLimit";
import { sendSms } from "@/lib/sms";

export interface SendMessageResult {
  success: boolean;
  message?: string;
  error?: string;
}

/**
 * Sends an SMS from the admin workspace. The sender is always the configured
 * business SMS number (never a personal number from the UI).
 */
export async function sendAdminSmsAction(
  toPhone: string,
  body: string
): Promise<SendMessageResult> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, error: "You must be signed in as an admin to send messages." };
    }

    const digits = (toPhone || "").replace(/[^0-9]/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) {
      return { success: false, error: "Enter a valid 10-digit mobile number." };
    }

    const text = (body || "").trim();
    if (text.length < 5) {
      return { success: false, error: "Message is too short." };
    }

    const ip = headers().get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rl = await rateLimit(getClientKey("admin_sms", ip, digits), 20, 15 * 60 * 1000);
    if (!rl.ok) {
      return { success: false, error: `Too many messages. Try again in ${rl.retryAfterSec} seconds.` };
    }

    const result = await sendSms({
      toPhone: digits,
      body: `Tap & Toggle: ${text}`.slice(0, 1600),
    });

    if (result.skipped) {
      return {
        success: false,
        error: "SMS is not configured yet. Ask the owner to set up Twilio messaging.",
      };
    }
    if (!result.ok) {
      return { success: false, error: "Couldn't send the message right now. Please try again." };
    }

    return { success: true, message: "SMS sent." };
  } catch {
    return { success: false, error: "Couldn't send the message right now. Please try again." };
  }
}
