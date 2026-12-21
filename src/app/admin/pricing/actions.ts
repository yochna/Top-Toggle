"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import { pricingSchema } from "@/lib/validation/services";

type Target = { kind: "category" | "subcategory"; id: string };

/**
 * Replaces the active pricing rule for a category or subcategory. The old
 * rule is kept (inactive) so past bookings and the audit trail still show it.
 */
export async function setPricing(target: Target, input: unknown): Promise<ActionResult> {
  const a = await authorize("pricing.manage");
  if (!a.ok) return fail(a.error);
  if (!["category", "subcategory"].includes(target?.kind) || !uuidSchema.safeParse(target?.id).success) return fail("Unknown service.");
  const p = pricingSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const col = target.kind === "category" ? "category_id" : "subcategory_id";
  const supabase = createClient();
  const { error: e1 } = await supabase.from("service_pricing").update({ is_active: false }).eq(col, target.id).eq("society_id", a.auth.societyId).eq("is_active", true);
  if (e1) return fromDbError(e1);
  const { error } = await supabase.from("service_pricing").insert({
    society_id: a.auth.societyId,
    [col]: target.id,
    pricing_type: p.data.pricingType,
    amount: p.data.pricingType === "free" ? 0 : p.data.amount,
    unit_label: p.data.pricingType === "labour" ? p.data.unitLabel ?? "per hour" : p.data.unitLabel,
    notes: p.data.notes,
  });
  if (error) return fromDbError(error);
  revalidatePath("/admin/pricing");
  return { ok: true, message: "Price saved." };
}

/** Removes a subcategory override so it falls back to the category price. */
export async function clearPricing(target: Target): Promise<ActionResult> {
  const a = await authorize("pricing.manage");
  if (!a.ok) return fail(a.error);
  if (!["category", "subcategory"].includes(target?.kind) || !uuidSchema.safeParse(target?.id).success) return fail("Unknown service.");
  const col = target.kind === "category" ? "category_id" : "subcategory_id";
  const { error } = await createClient().from("service_pricing").update({ is_active: false }).eq(col, target.id).eq("society_id", a.auth.societyId).eq("is_active", true);
  if (error) return fromDbError(error);
  revalidatePath("/admin/pricing");
  return { ok: true, message: target.kind === "subcategory" ? "Override removed — the service price applies." : "Price removed." };
}
