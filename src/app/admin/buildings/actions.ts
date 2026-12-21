"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import { apartmentNumber, apartmentSchema, buildingSchema, floorLabel, generateApartmentsSchema } from "@/lib/validation/structure";

const PATH = "/admin/buildings";

export async function createBuilding(input: unknown): Promise<ActionResult<{ id: string }>> {
  const a = await authorize("structure.manage");
  if (!a.ok) return fail(a.error);
  const p = buildingSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { data, error } = await createClient()
    .from("buildings")
    .insert({ society_id: a.auth.societyId, name: p.data.name, code: p.data.code })
    .select("id")
    .single();
  if (error) return error.code === "23505" ? fail("A tower with that name already exists.") : fromDbError(error);
  revalidatePath(PATH);
  return { ok: true, data: { id: data.id }, message: `${p.data.name} added.` };
}

export async function updateBuilding(id: string, input: unknown): Promise<ActionResult> {
  const a = await authorize("structure.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown tower.");
  const p = buildingSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await createClient().from("buildings").update({ name: p.data.name, code: p.data.code }).eq("id", id).eq("society_id", a.auth.societyId);
  if (error) return error.code === "23505" ? fail("A tower with that name already exists.") : fromDbError(error);
  revalidatePath(PATH, "layout");
  return { ok: true, message: "Tower updated." };
}

export async function archiveBuilding(id: string): Promise<ActionResult> {
  const a = await authorize("structure.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown tower.");
  const supabase = createClient();
  const { data: apts } = await supabase.from("apartments").select("id").eq("building_id", id).is("deleted_at", null);
  const ids = (apts ?? []).map((x) => x.id);
  if (ids.length) {
    const { count } = await supabase.from("apartment_residents").select("id", { count: "exact", head: true }).in("apartment_id", ids).eq("status", "active");
    if (count) return fail(`This tower still has ${count} active resident${count === 1 ? "" : "s"}. Move or deactivate them first.`);
  }
  const now = new Date().toISOString();
  const { error } = await supabase.from("apartments").update({ deleted_at: now }).eq("building_id", id).eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  const { error: e2 } = await supabase.from("buildings").update({ deleted_at: now }).eq("id", id).eq("society_id", a.auth.societyId);
  if (e2) return fromDbError(e2);
  revalidatePath(PATH, "layout");
  return { ok: true, message: "Tower archived." };
}

/** Ensures floor rows exist for the given levels; returns level -> floor id. */
async function ensureFloors(societyId: string, buildingId: string, levels: number[]) {
  const supabase = createClient();
  const unique = [...new Set(levels)];
  if (unique.length) {
    const { error } = await supabase
      .from("floors")
      .upsert(unique.map((level) => ({ society_id: societyId, building_id: buildingId, level, label: floorLabel(level) })), {
        onConflict: "building_id,level",
        ignoreDuplicates: true,
      });
    if (error) throw error;
  }
  const { data, error } = await supabase.from("floors").select("id, level").eq("building_id", buildingId);
  if (error) throw error;
  return new Map((data ?? []).map((f) => [f.level as number, f.id as string]));
}

export async function generateApartments(buildingId: string, input: unknown): Promise<ActionResult<{ created: number; skipped: number }>> {
  const a = await authorize("structure.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(buildingId).success) return fail("Unknown tower.");
  const p = generateApartmentsSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const supabase = createClient();
  const { data: b } = await supabase.from("buildings").select("id, name, code").eq("id", buildingId).eq("society_id", a.auth.societyId).maybeSingle();
  if (!b) return fail("Unknown tower.");

  const tower = b.code || b.name.replace(/^tower\s*/i, "").trim() || b.name;
  const wanted: { number: string; level: number }[] = [];
  for (let f = p.data.floorFrom; f <= p.data.floorTo; f++) {
    for (let u = 1; u <= p.data.unitsPerFloor; u++) wanted.push({ number: apartmentNumber(p.data.pattern, tower, f, u), level: f });
  }
  if (new Set(wanted.map((w) => w.number)).size !== wanted.length) return fail("That pattern produces duplicate flat numbers. Include {F} and {U}.");

  try {
    const floors = await ensureFloors(a.auth.societyId, buildingId, wanted.map((w) => w.level));
    const { data: existing } = await supabase.from("apartments").select("number").eq("building_id", buildingId);
    const have = new Set((existing ?? []).map((x) => x.number));
    const rows = wanted
      .filter((w) => !have.has(w.number))
      .map((w) => ({ society_id: a.auth.societyId, building_id: buildingId, floor_id: floors.get(w.level) ?? null, number: w.number }));
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supabase.from("apartments").insert(rows.slice(i, i + 500));
      if (error) return fromDbError(error);
    }
    revalidatePath(PATH, "layout");
    return { ok: true, data: { created: rows.length, skipped: wanted.length - rows.length }, message: `${rows.length} flats added${wanted.length - rows.length ? `, ${wanted.length - rows.length} already existed` : ""}.` };
  } catch (e) {
    return fromDbError(e as { code?: string; message?: string });
  }
}

export async function createApartment(buildingId: string, input: unknown): Promise<ActionResult> {
  const a = await authorize("structure.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(buildingId).success) return fail("Unknown tower.");
  const p = apartmentSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  try {
    let floorId: string | null = null;
    if (p.data.floorLevel != null) floorId = (await ensureFloors(a.auth.societyId, buildingId, [p.data.floorLevel])).get(p.data.floorLevel) ?? null;
    const { error } = await createClient()
      .from("apartments")
      .insert({ society_id: a.auth.societyId, building_id: buildingId, floor_id: floorId, number: p.data.number });
    if (error) return error.code === "23505" ? fail("That flat number already exists in this tower.") : fromDbError(error);
  } catch (e) {
    return fromDbError(e as { code?: string });
  }
  revalidatePath(PATH, "layout");
  return { ok: true, message: `Flat ${p.data.number} added.` };
}

export async function setApartmentOccupied(id: string, occupied: boolean): Promise<ActionResult> {
  const a = await authorize("structure.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown flat.");
  const { error } = await createClient().from("apartments").update({ is_occupied: occupied }).eq("id", id).eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  revalidatePath(PATH, "layout");
  return { ok: true };
}
