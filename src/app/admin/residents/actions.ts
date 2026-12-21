"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { normalizePhone, uuidSchema } from "@/lib/validation/common";
import { MAX_IMPORT_ROWS, parseOccupancy, residentSchema, type Occupancy, type ResidentImportRow } from "@/lib/validation/residents";
import { z } from "zod";

const PATH = "/admin/residents";

function duplicateMessage(err: { code?: string }) {
  return err.code === "23505" ? fail("This person is already listed as an active resident of that flat.") : null;
}

export async function createResident(input: unknown): Promise<ActionResult<{ id: string; linked: boolean }>> {
  const a = await authorize("residents.manage");
  if (!a.ok) return fail(a.error);
  const p = residentSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { data, error } = await createClient()
    .from("apartment_residents")
    .insert({
      society_id: a.auth.societyId,
      apartment_id: v.apartmentId,
      full_name: v.fullName,
      email: v.email,
      phone: v.phone,
      occupancy: v.occupancy,
      is_primary: v.isPrimary,
      moved_in_on: v.movedInOn,
    })
    .select("id, member_id")
    .single();
  if (error) return duplicateMessage(error) ?? fromDbError(error);
  revalidatePath(PATH);
  const linked = !!data.member_id;
  return {
    ok: true,
    data: { id: data.id, linked },
    message: linked ? `${v.fullName} added and linked to their existing account.` : `${v.fullName} added. They can sign up with this email or mobile.`,
  };
}

export async function updateResident(id: string, input: unknown): Promise<ActionResult> {
  const a = await authorize("residents.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown resident.");
  const p = residentSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { error, count } = await createClient()
    .from("apartment_residents")
    .update(
      {
        apartment_id: v.apartmentId,
        full_name: v.fullName,
        email: v.email,
        phone: v.phone,
        occupancy: v.occupancy,
        is_primary: v.isPrimary,
        moved_in_on: v.movedInOn,
      },
      { count: "exact" },
    )
    .eq("id", id)
    .eq("society_id", a.auth.societyId);
  if (error) return duplicateMessage(error) ?? fromDbError(error);
  if (!count) return fail("Resident not found.");
  revalidatePath(PATH);
  return { ok: true, message: "Resident updated." };
}

export async function setResidentStatus(id: string, active: boolean): Promise<ActionResult> {
  const a = await authorize("residents.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown resident.");
  const today = new Date().toISOString().slice(0, 10);
  const { error, count } = await createClient()
    .from("apartment_residents")
    .update(active ? { status: "active", moved_out_on: null } : { status: "former", moved_out_on: today, is_primary: false }, { count: "exact" })
    .eq("id", id)
    .eq("society_id", a.auth.societyId);
  if (error) return duplicateMessage(error) ?? fromDbError(error);
  if (!count) return fail("Resident not found.");
  revalidatePath(PATH);
  return { ok: true, message: active ? "Resident reactivated." : "Marked as moved out. Their access to this society has been removed." };
}

// ---------------------------------------------------------------------------
// Bulk import
// ---------------------------------------------------------------------------

export type ImportRowResult = {
  row: number; // 1-based data row number (excluding header)
  status: "ok" | "error" | "duplicate";
  messages: string[];
  apartment?: string;
};

export type ImportReport = {
  total: number;
  valid: number;
  errors: number;
  duplicates: number;
  created: number;
  rows: ImportRowResult[];
};

const rowsSchema = z.array(z.record(z.string(), z.string().max(500))).min(1, "The file has no data rows.").max(MAX_IMPORT_ROWS, `Import at most ${MAX_IMPORT_ROWS} rows at a time.`);

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Validates (and when commit = true, inserts) resident rows. Rows are
 * matched to existing flats by tower name/code and flat number. Only valid,
 * non-duplicate rows are written; nothing is written on a dry run.
 */
export async function importResidents(rawRows: unknown, commit: boolean): Promise<ActionResult<ImportReport>> {
  const a = await authorize("residents.manage");
  if (!a.ok) return fail(a.error);
  const parsed = rowsSchema.safeParse(rawRows);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const rows = parsed.data as ResidentImportRow[];
  const sid = a.auth.societyId;
  const supabase = createClient();

  const [{ data: buildings, error: e1 }, { data: apts, error: e2 }, { data: existing, error: e3 }] = await Promise.all([
    supabase.from("buildings").select("id, name, code").eq("society_id", sid).is("deleted_at", null),
    supabase.from("apartments").select("id, building_id, number").eq("society_id", sid).is("deleted_at", null),
    supabase.from("apartment_residents").select("apartment_id, email, phone").eq("society_id", sid).eq("status", "active"),
  ]);
  if (e1 || e2 || e3) return fromDbError(e1 ?? e2 ?? e3);

  const towerByKey = new Map<string, string>();
  for (const b of buildings ?? []) {
    towerByKey.set(key(b.name), b.id);
    if (b.code) towerByKey.set(key(b.code), b.id);
  }
  const aptByKey = new Map<string, { id: string; number: string }>();
  for (const ap of apts ?? []) aptByKey.set(`${ap.building_id}|${key(ap.number)}`, { id: ap.id, number: ap.number });
  const taken = new Set<string>();
  for (const r of existing ?? []) {
    if (r.email) taken.add(`${r.apartment_id}|e|${String(r.email).toLowerCase()}`);
    if (r.phone) taken.add(`${r.apartment_id}|p|${r.phone}`);
  }

  const results: ImportRowResult[] = [];
  const inserts: Record<string, unknown>[] = [];
  const emailCheck = z.string().email();

  rows.forEach((r, i) => {
    const messages: string[] = [];
    const name = (r.name ?? "").trim();
    if (name.length < 2) messages.push("Name is missing");
    if (name.length > 120) messages.push("Name is too long");

    const email = (r.email ?? "").trim().toLowerCase() || null;
    if (email && !emailCheck.safeParse(email).success) messages.push(`"${r.email}" is not a valid email`);
    const phoneRaw = (r.phone ?? "").trim();
    const phone = phoneRaw ? normalizePhone(phoneRaw) : null;
    if (phoneRaw && !phone) messages.push(`"${phoneRaw}" is not a valid mobile number`);
    if (!email && !phoneRaw) messages.push("Add an email or mobile");

    const occupancy: Occupancy | null = parseOccupancy(r.occupancy);
    if (!occupancy) messages.push(`Unknown occupancy "${r.occupancy}" (use owner, tenant, family or other)`);

    let apartment: { id: string; number: string } | undefined;
    const towerId = towerByKey.get(key(r.tower ?? ""));
    if (!r.tower?.trim()) messages.push("Tower is missing");
    else if (!towerId) messages.push(`Tower "${r.tower}" not found`);
    else if (!r.flat?.trim()) messages.push("Flat is missing");
    else {
      apartment = aptByKey.get(`${towerId}|${key(r.flat)}`);
      if (!apartment) messages.push(`Flat "${r.flat}" not found in ${r.tower}`);
    }

    if (messages.length) {
      results.push({ row: i + 1, status: "error", messages, apartment: apartment?.number });
      return;
    }
    const dupKeys = [email && `${apartment!.id}|e|${email}`, phone && `${apartment!.id}|p|${phone}`].filter(Boolean) as string[];
    if (dupKeys.some((k) => taken.has(k))) {
      results.push({ row: i + 1, status: "duplicate", messages: ["Already listed for this flat (in the society or earlier in this file)"], apartment: apartment!.number });
      return;
    }
    dupKeys.forEach((k) => taken.add(k));
    const primary = ["yes", "y", "true", "1", "primary"].includes((r.primary ?? "").trim().toLowerCase());
    inserts.push({ society_id: sid, apartment_id: apartment!.id, full_name: name, email, phone, occupancy, is_primary: primary });
    results.push({ row: i + 1, status: "ok", messages: [], apartment: apartment!.number });
  });

  let created = 0;
  if (commit && inserts.length) {
    for (let i = 0; i < inserts.length; i += 500) {
      const chunk = inserts.slice(i, i + 500);
      const { error, count } = await supabase.from("apartment_residents").insert(chunk, { count: "exact" });
      if (error) {
        revalidatePath(PATH);
        const f = fromDbError(error);
        return fail(`Import stopped after ${created} resident${created === 1 ? "" : "s"}. ${f.ok ? "" : f.error}`.trim());
      }
      created += count ?? chunk.length;
    }
    revalidatePath(PATH);
  }

  const report: ImportReport = {
    total: rows.length,
    valid: results.filter((r) => r.status === "ok").length,
    errors: results.filter((r) => r.status === "error").length,
    duplicates: results.filter((r) => r.status === "duplicate").length,
    created,
    rows: results,
  };
  return { ok: true, data: report, message: commit ? `Imported ${created} resident${created === 1 ? "" : "s"}.` : undefined };
}
