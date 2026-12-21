"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { normalizePhone, uuidSchema } from "@/lib/validation/common";
import { AVAILABILITY, leaveSchema, technicianSchema, weeklyHoursSchema } from "@/lib/validation/technicians";
import type { ImportReport, ImportRowResult } from "@/components/admin/import-wizard";

const PATH = "/admin/technicians";

function dup(error: { code?: string; message?: string }) {
  if (error.code === "23505") return fail("A technician with this mobile number already exists in your society.");
  return null;
}

async function saveSkills(societyId: string, technicianId: string, skills: string[]) {
  const supabase = createClient();
  const del = supabase.from("technician_skills").delete().eq("technician_id", technicianId);
  const { error } = skills.length ? await del.not("category_id", "in", `(${skills.join(",")})`) : await del;
  if (error) return error;
  if (!skills.length) return null;
  const { error: e2 } = await supabase
    .from("technician_skills")
    .upsert(skills.map((category_id) => ({ technician_id: technicianId, category_id, society_id: societyId })), { onConflict: "technician_id,category_id", ignoreDuplicates: true });
  return e2;
}

export async function createTechnician(input: unknown): Promise<ActionResult<{ id: string }>> {
  const a = await authorize("technicians.manage");
  if (!a.ok) return fail(a.error);
  const p = technicianSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { data, error } = await createClient()
    .from("technicians")
    .insert({
      society_id: a.auth.societyId,
      full_name: v.fullName,
      phone: v.phone,
      email: v.email,
      kind: v.kind,
      vendor_id: v.kind === "vendor" ? v.vendorId : null,
      max_jobs_per_day: v.maxJobsPerDay,
    })
    .select("id, member_id")
    .single();
  if (error) return dup(error) ?? fromDbError(error);
  const e2 = await saveSkills(a.auth.societyId, data.id, v.skills);
  if (e2) return fromDbError(e2);
  revalidatePath(PATH);
  return {
    ok: true,
    data: { id: data.id },
    message: data.member_id ? `${v.fullName} added and linked to their account.` : `${v.fullName} added. They can sign in with this mobile or email.`,
  };
}

export async function updateTechnician(id: string, input: unknown): Promise<ActionResult> {
  const a = await authorize("technicians.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown technician.");
  const p = technicianSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { error, count } = await createClient()
    .from("technicians")
    .update(
      { full_name: v.fullName, phone: v.phone, email: v.email, kind: v.kind, vendor_id: v.kind === "vendor" ? v.vendorId : null, max_jobs_per_day: v.maxJobsPerDay },
      { count: "exact" },
    )
    .eq("id", id)
    .eq("society_id", a.auth.societyId);
  if (error) return dup(error) ?? fromDbError(error);
  if (!count) return fail("Technician not found.");
  const e2 = await saveSkills(a.auth.societyId, id, v.skills);
  if (e2) return fromDbError(e2);
  revalidatePath(PATH, "layout");
  return { ok: true, message: "Technician updated." };
}

export async function setTechnicianActive(id: string, active: boolean): Promise<ActionResult> {
  const a = await authorize("technicians.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown technician.");
  const { error, count } = await createClient().from("technicians").update({ is_active: active }, { count: "exact" }).eq("id", id).eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (!count) return fail("Technician not found.");
  revalidatePath(PATH, "layout");
  return { ok: true, message: active ? "Technician reactivated." : "Technician deactivated. They can no longer sign in to this society." };
}

/** Manual availability override by an admin (shown to assigners). */
export async function setAvailability(id: string, status: string): Promise<ActionResult> {
  const a = await authorize("technicians.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success || !(AVAILABILITY as readonly string[]).includes(status)) return fail("Invalid availability.");
  const { error, count } = await createClient()
    .from("technicians")
    .update({ availability: status, availability_overridden_by: a.auth.ctx.userId, availability_updated_at: new Date().toISOString() }, { count: "exact" })
    .eq("id", id)
    .eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (!count) return fail("Technician not found.");
  revalidatePath(PATH, "layout");
  return { ok: true, message: "Availability updated." };
}

export async function saveWeeklyHours(id: string, input: unknown): Promise<ActionResult> {
  const a = await authorize("technicians.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown technician.");
  const p = weeklyHoursSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0].message);
  const supabase = createClient();
  const { error } = await supabase.from("technician_availability").delete().eq("technician_id", id).eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (p.data.length) {
    const { error: e2 } = await supabase
      .from("technician_availability")
      .insert(p.data.map((r) => ({ society_id: a.auth.societyId, technician_id: id, day_of_week: r.day, start_time: r.start, end_time: r.end })));
    if (e2) return fromDbError(e2);
  }
  revalidatePath(`${PATH}/${id}`);
  return { ok: true, message: p.data.length ? "Working hours saved." : "Working hours cleared — society hours apply." };
}

export async function addLeave(id: string, input: unknown): Promise<ActionResult> {
  const a = await authorize("technicians.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown technician.");
  const p = leaveSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const { error } = await createClient()
    .from("technician_leaves")
    .insert({ society_id: a.auth.societyId, technician_id: id, starts_on: p.data.startsOn, ends_on: p.data.endsOn, reason: p.data.reason });
  if (error) return fromDbError(error);
  revalidatePath(`${PATH}/${id}`);
  return { ok: true, message: "Leave added." };
}

export async function removeLeave(technicianId: string, leaveId: string): Promise<ActionResult> {
  const a = await authorize("technicians.manage");
  if (!a.ok) return fail(a.error);
  if (!uuidSchema.safeParse(leaveId).success) return fail("Unknown leave.");
  const { error, count } = await createClient().from("technician_leaves").delete({ count: "exact" }).eq("id", leaveId).eq("society_id", a.auth.societyId);
  if (error) return fromDbError(error);
  if (!count) return fail("Leave not found.");
  revalidatePath(`${PATH}/${technicianId}`);
  return { ok: true, message: "Leave removed." };
}

// ---------------------------------------------------------------------------
// Bulk import
// ---------------------------------------------------------------------------
const rowsSchema = z.array(z.record(z.string(), z.string().max(500))).min(1, "The file has no data rows.").max(1000, "Import at most 1,000 technicians at a time.");
const k = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export async function importTechnicians(rawRows: unknown, commit: boolean): Promise<ActionResult<ImportReport>> {
  const a = await authorize("technicians.manage");
  if (!a.ok) return fail(a.error);
  const parsed = rowsSchema.safeParse(rawRows);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const sid = a.auth.societyId;
  const supabase = createClient();
  const [{ data: cats, error: e1 }, { data: vendors, error: e2 }, { data: existing, error: e3 }] = await Promise.all([
    supabase.from("service_categories").select("id, name, slug").eq("society_id", sid).is("deleted_at", null),
    supabase.from("vendors").select("id, name").eq("society_id", sid).is("deleted_at", null),
    supabase.from("technicians").select("phone").eq("society_id", sid),
  ]);
  if (e1 || e2 || e3) return fromDbError(e1 ?? e2 ?? e3);
  const catBy = new Map<string, string>();
  for (const c of cats ?? []) {
    catBy.set(k(c.name), c.id);
    catBy.set(k(c.slug), c.id);
  }
  const vendorBy = new Map((vendors ?? []).map((v) => [k(v.name), v.id as string]));
  const taken = new Set((existing ?? []).map((t) => t.phone as string));
  const emailCheck = z.string().email();

  const results: ImportRowResult[] = [];
  const plans: { row: Record<string, unknown>; skills: string[] }[] = [];
  parsed.data.forEach((r, i) => {
    const messages: string[] = [];
    const name = (r.name ?? "").trim();
    if (name.length < 2) messages.push("Name is missing");
    const phone = r.phone ? normalizePhone(r.phone) : null;
    if (!r.phone?.trim()) messages.push("Mobile is missing");
    else if (!phone) messages.push(`"${r.phone}" is not a valid mobile number`);
    const email = (r.email ?? "").trim().toLowerCase() || null;
    if (email && !emailCheck.safeParse(email).success) messages.push(`"${r.email}" is not a valid email`);
    const skills: string[] = [];
    for (const s of (r.skills ?? "").split(/[,;/|]/).map((x) => x.trim()).filter(Boolean)) {
      const id = catBy.get(k(s));
      if (id) skills.push(id);
      else messages.push(`Unknown skill "${s}"`);
    }
    let vendorId: string | null = null;
    if (r.vendor?.trim()) {
      vendorId = vendorBy.get(k(r.vendor)) ?? null;
      if (!vendorId) messages.push(`Vendor "${r.vendor}" not found — add it under Vendors first`);
    }
    const maxJobs = r.maxJobs?.trim() ? Number(r.maxJobs) : 8;
    if (!Number.isInteger(maxJobs) || maxJobs < 1 || maxJobs > 50) messages.push("Max jobs per day must be 1–50");
    if (messages.length) return results.push({ row: i + 1, status: "error", messages });
    if (taken.has(phone!)) return results.push({ row: i + 1, status: "duplicate", messages: ["Mobile already used by another technician"] });
    taken.add(phone!);
    plans.push({
      row: { society_id: sid, full_name: name, phone, email, kind: vendorId ? "vendor" : "staff", vendor_id: vendorId, max_jobs_per_day: maxJobs },
      skills: Array.from(new Set(skills)),
    });
    results.push({ row: i + 1, status: "ok", messages: [] });
  });

  let created = 0;
  if (commit && plans.length) {
    const { data, error } = await supabase.from("technicians").insert(plans.map((p) => p.row)).select("id, phone");
    if (error) return dup(error) ?? fromDbError(error);
    created = data.length;
    const idByPhone = new Map(data.map((t) => [t.phone as string, t.id as string]));
    const skillRows = plans.flatMap((p) => p.skills.map((category_id) => ({ technician_id: idByPhone.get(p.row.phone as string)!, category_id, society_id: sid })));
    if (skillRows.length) {
      const { error: e4 } = await supabase.from("technician_skills").insert(skillRows);
      if (e4) return fromDbError(e4);
    }
    revalidatePath(PATH);
  }
  return {
    ok: true,
    data: {
      total: parsed.data.length,
      valid: results.filter((r) => r.status === "ok").length,
      errors: results.filter((r) => r.status === "error").length,
      duplicates: results.filter((r) => r.status === "duplicate").length,
      created,
      rows: results,
    },
    message: commit ? `Imported ${created} technician${created === 1 ? "" : "s"}.` : undefined,
  };
}
