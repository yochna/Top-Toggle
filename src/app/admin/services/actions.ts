"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import { categorySchema, slugify, subcategorySchema } from "@/lib/validation/services";

const PATH = "/admin/services";

function categoryRow(v: ReturnType<typeof categorySchema.parse>) {
  return {
    name: v.name,
    description: v.description,
    icon: v.icon,
    estimated_duration_minutes: v.estimatedDurationMinutes,
    allow_urgent: v.allowUrgent,
    allow_emergency: v.allowEmergency,
    requires_photo: v.requiresPhoto,
    resident_visible: v.residentVisible,
  };
}

export async function createCategory(input: unknown): Promise<ActionResult<{ id: string }>> {
  const a = await authorize("services.manage");
  if (!a.ok) return fail(a.error);
  const p = categorySchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const supabase = createClient();
  const sid = a.auth.societyId;
  const { data: existing } = await supabase.from("service_categories").select("slug, display_order").eq("society_id", sid);
  const slugs = new Set((existing ?? []).map((c) => c.slug));
  const base = slugify(p.data.name);
  let slug = base;
  for (let i = 2; slugs.has(slug); i++) slug = `${base}-${i}`;
  const order = Math.max(0, ...(existing ?? []).map((c) => c.display_order)) + 1;
  const { data, error } = await supabase
    .from("service_categories")
    .insert({ society_id: sid, slug, display_order: order, ...categoryRow(p.data) })
    .select("id")
    .single();
  if (error) return fromDbError(error);
  // Every category gets an "Other" option so residents can always describe their issue.
  await supabase.from("service_subcategories").insert({ society_id: sid, category_id: data.id, name: "Other", is_other: true, display_order: 999 });
  revalidatePath(PATH);
  return { ok: true, data: { id: data.id }, message: `${p.data.name} added.` };
}

export async function updateCategory(id: string, input: unknown): Promise<ActionResult> {
  const a = await authorize("services.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown service.");
  const p = categorySchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error, count } = await createClient().from("service_categories").update(categoryRow(p.data), { count: "exact" }).eq("id", id).eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (!count) return fail("Service not found.");
  revalidatePath(PATH, "layout");
  return { ok: true, message: "Service updated." };
}

export async function setCategoryFlag(id: string, flag: "is_active" | "resident_visible", value: boolean): Promise<ActionResult> {
  const a = await authorize("services.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success || !["is_active", "resident_visible"].includes(flag)) return fail("Invalid change.");
  const { error, count } = await createClient().from("service_categories").update({ [flag]: value }, { count: "exact" }).eq("id", id).eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (!count) return fail("Service not found.");
  revalidatePath(PATH, "layout");
  return { ok: true };
}

/** Moves a category or subcategory one step up/down by swapping display_order. */
export async function moveService(kind: "category" | "subcategory", id: string, direction: -1 | 1): Promise<ActionResult> {
  const a = await authorize("services.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success || ![-1, 1].includes(direction)) return fail("Invalid move.");
  const table = kind === "category" ? "service_categories" : "service_subcategories";
  const supabase = createClient();
  const { data: me } = await supabase.from(table).select(kind === "category" ? "id" : "id, category_id").eq("id", id).eq("society_id", a.auth.societyId).maybeSingle();
  if (!me) return fail("Not found.");
  const row = me as unknown as { id: string; category_id?: string };
  let q = supabase.from(table).select("id, display_order").eq("society_id", a.auth.societyId).is("deleted_at", null);
  if (kind === "subcategory") q = q.eq("category_id", row.category_id!);
  const { data: siblings, error } = await q.order("display_order").order("name");
  if (error) return fromDbError(error);
  const list = (siblings ?? []) as { id: string; display_order: number }[];
  const i = list.findIndex((s) => s.id === id);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= list.length) return { ok: true };
  // Renumber the whole list so ties never block a move.
  [list[i], list[j]] = [list[j], list[i]];
  for (const [n, s] of list.entries()) {
    if (s.display_order !== n + 1) {
      const { error: e } = await supabase.from(table).update({ display_order: n + 1 }).eq("id", s.id);
      if (e) return fromDbError(e);
    }
  }
  revalidatePath(PATH, "layout");
  return { ok: true };
}

export async function createSubcategory(categoryId: string, input: unknown): Promise<ActionResult> {
  const a = await authorize("services.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(categoryId).success) return fail("Unknown service.");
  const p = subcategorySchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const supabase = createClient();
  const { data: sibs } = await supabase.from("service_subcategories").select("display_order, is_other").eq("category_id", categoryId);
  const order = Math.max(0, ...(sibs ?? []).filter((s) => !s.is_other).map((s) => s.display_order)) + 1;
  const { error } = await supabase
    .from("service_subcategories")
    .insert({ society_id: a.auth.societyId, category_id: categoryId, name: p.data.name, description: p.data.description, display_order: order });
  if (error) return error.code === "23505" ? fail("That issue type already exists in this service.") : fromDbError(error);
  revalidatePath(`${PATH}/${categoryId}`);
  return { ok: true, message: `${p.data.name} added.` };
}

export async function updateSubcategory(id: string, input: unknown): Promise<ActionResult> {
  const a = await authorize("services.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown issue type.");
  const p = subcategorySchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error, count } = await createClient()
    .from("service_subcategories")
    .update({ name: p.data.name, description: p.data.description }, { count: "exact" })
    .eq("id", id)
    .eq("society_id", a.auth.societyId);
  if (error) return error.code === "23505" ? fail("That issue type already exists in this service.") : fromDbError(error);
  if (!count) return fail("Issue type not found.");
  revalidatePath(PATH, "layout");
  return { ok: true, message: "Saved." };
}

export async function setSubcategoryActive(id: string, active: boolean): Promise<ActionResult> {
  const a = await authorize("services.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown issue type.");
  const { error, count } = await createClient().from("service_subcategories").update({ is_active: active }, { count: "exact" }).eq("id", id).eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (!count) return fail("Issue type not found.");
  revalidatePath(PATH, "layout");
  return { ok: true };
}
