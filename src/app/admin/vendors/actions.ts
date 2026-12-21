"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import { vendorSchema } from "@/lib/validation/technicians";

const PATH = "/admin/vendors";
const row = (v: ReturnType<typeof vendorSchema.parse>) => ({ name: v.name, contact_person: v.contactPerson, phone: v.phone, email: v.email, gstin: v.gstin, notes: v.notes });

export async function createVendor(input: unknown): Promise<ActionResult> {
  const a = await authorize("vendors.manage");
  if (!a.ok) return fail(a.error);
  const p = vendorSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await createClient().from("vendors").insert({ society_id: a.auth.societyId, ...row(p.data) });
  if (error) return fromDbError(error);
  revalidatePath(PATH);
  return { ok: true, message: `${p.data.name} added.` };
}

export async function updateVendor(id: string, input: unknown): Promise<ActionResult> {
  const a = await authorize("vendors.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown vendor.");
  const p = vendorSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error, count } = await createClient().from("vendors").update(row(p.data), { count: "exact" }).eq("id", id).eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (!count) return fail("Vendor not found.");
  revalidatePath(PATH);
  return { ok: true, message: "Vendor updated." };
}

export async function setVendorActive(id: string, active: boolean): Promise<ActionResult> {
  const a = await authorize("vendors.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown vendor.");
  const { error, count } = await createClient().from("vendors").update({ is_active: active }, { count: "exact" }).eq("id", id).eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (!count) return fail("Vendor not found.");
  revalidatePath(PATH);
  return { ok: true, message: active ? "Vendor reactivated." : "Vendor deactivated." };
}
