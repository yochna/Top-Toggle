"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import { rateLimit } from "@/lib/rate-limit";

function refresh() {
  for (const p of ["/pro", "/admin"]) revalidatePath(p, "layout");
}

/** The Pro reports a UPI payment: what they owe, or ten visits ahead. The amount is worked out in the database. */
export async function payPlatformDue(reference: string, ahead = false): Promise<ActionResult> {
  const a = await authorize({ pro: true });
  if (!a.ok) return fail(a.error);
  const ref = String(reference).replace(/\s/g, "");
  if (!/^\d{12}$/.test(ref)) return fail("Enter the 12-digit UPI transaction number.");
  if (!(await rateLimit(`dues:${a.ctx.userId}`, 10, 10 * 60_000))) return fail("Too many attempts. Wait a few minutes.");
  const { data, error } = await (await createClient()).rpc(ahead === true ? "pay_platform_ahead" : "pay_platform_due", { p_reference: ref });
  if (error) return fromDbError(error, "Could not save this payment.");
  refresh();
  return { ok: true, message: (data as { unlocked: boolean }).unlocked ? "Thanks. You can get new jobs now." : "Thanks. You can get new jobs once we've checked this payment." };
}

export async function reviewDuePayment(id: string, received: boolean): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["visit_fees.manage"] });
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown payment.");
  const { error } = await (await createClient()).rpc("review_due_payment", { p_id: id, p_received: received === true });
  if (error) return fromDbError(error, "Could not save this.");
  refresh();
  return { ok: true, message: received ? "Marked as received." : "Marked as not received. The Pro can't be given new jobs until they pay." };
}

export async function recordDueCash(input: unknown): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["visit_fees.manage"] });
  if (!a.ok) return fail(a.error);
  const p = z.object({ proId: uuidSchema, amount: z.coerce.number().positive("Enter the amount").max(1_000_000) }).safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await (await createClient()).rpc("record_due_cash", { p_pro_id: p.data.proId, p_amount: p.data.amount });
  if (error) return fromDbError(error, "Could not record the cash.");
  refresh();
  return { ok: true, message: "Cash recorded." };
}

/** Staff already sent the unused money back; this records it. */
export async function refundDueBalance(proId: string, reference: string): Promise<ActionResult> {
  const a = await authorize({ anyOf: ["visit_fees.manage"] });
  if (!a.ok) return fail(a.error);
  const ref = String(reference).replace(/\s/g, "");
  if (!uuidSchema.safeParse(proId).success) return fail("Unknown Pro.");
  if (ref && !/^\d{12}$/.test(ref)) return fail("Enter the 12-digit UPI transaction number, or leave it empty for cash.");
  const { error } = await (await createClient()).rpc("refund_due_balance", { p_pro_id: proId, p_reference: ref || null });
  if (error) return fromDbError(error, "Could not record this.");
  refresh();
  return { ok: true, message: "Recorded. The Pro has been told." };
}
