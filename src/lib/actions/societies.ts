"use server";

import { revalidatePath, updateTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, fromZod, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/common";
import { inviteLink } from "@/lib/invite-link";
import { addProSchema, checkItemSchema, decideSchema, setCheckSchema, societyAccessSchema, societyAdminSchema, societyDecisionSchema, societySchema } from "@/lib/validation/societies";

// Who may do what is decided in the database: a society admin reaches only
// their own society, and nobody can approve themselves.

type Guard = Parameters<typeof authorize>[0];
async function call(guard: Guard, fn: string, args: Record<string, unknown>, message: string, paths: string[], fallback: string): Promise<ActionResult> {
  const a = await authorize(guard);
  if (!a.ok) return fail(a.error);
  const { error } = await (await createClient()).rpc(fn, args);
  if (error) return fromDbError(error, fallback);
  for (const p of paths) revalidatePath(p, "layout");
  return { ok: true, message };
}

/** A society admin, or platform staff who look after societies. */
async function reviewer(): Promise<{ ok: true } | { ok: false; error: string }> {
  const a = await authorize();
  if (!a.ok) return a;
  return a.ctx.societies.length || a.ctx.can("societies.manage") ? { ok: true } : { ok: false, error: "You don't have permission to do that." };
}

// --- The Pro -----------------------------------------------------------------
export async function applyToSociety(societyId: string): Promise<ActionResult> {
  if (!uuidSchema.safeParse(societyId).success) return fail("Choose a society.");
  return call({ pro: true }, "apply_to_society", { p_society_id: societyId }, "Sent. The society's admin will check your details.", ["/pro", "/society"], "Could not send your application.");
}
export async function declineSocietyInvite(societyId: string): Promise<ActionResult> {
  if (!uuidSchema.safeParse(societyId).success) return fail("Unknown invite.");
  return call({ pro: true }, "decline_society_invite", { p_society_id: societyId }, "Invite declined.", ["/pro"], "Could not decline the invite.");
}

// --- The society's admin -------------------------------------------------------
/** Returns the link to send them. It fills in their form and approves nothing. */
/** Adds a Pro with the complete verification. Returns the private link to send them. */
export async function addPro(input: unknown): Promise<ActionResult<{ link: string }>> {
  const r = await reviewer();
  if (!r.ok) return fail(r.error);
  const p = addProSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const { data, error } = await (await createClient()).rpc("society_add_verified_pro", {
    p_society_id: v.societyId, p_name: v.name, p_phone: v.phone, p_email: v.email, p_skills: v.skills, p_experience_years: v.experienceYears,
    p_area: v.area, p_pincode: v.pincode, p_documents: v.documents, p_checks: v.checks, p_agreed: v.agreed,
  });
  if (error) return fromDbError(error, "Could not add this Pro.");
  revalidatePath("/society", "layout");
  return { ok: true, data: { link: inviteLink(data as string) } };
}
export async function cancelInvite(id: string): Promise<ActionResult> {
  const r = await reviewer();
  if (!r.ok) return fail(r.error);
  if (!uuidSchema.safeParse(id).success) return fail("Unknown invite.");
  return call({}, "society_cancel_invite", { p_invite_id: id }, "Invite removed.", ["/society"], "Could not remove the invite.");
}
export async function setCheck(input: unknown): Promise<ActionResult> {
  const r = await reviewer();
  if (!r.ok) return fail(r.error);
  const p = setCheckSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  return call({}, "society_set_check", { p_membership_id: v.membershipId, p_item: v.item, p_state: v.state, p_note: v.note }, v.state === "verified" ? "Check passed." : v.state === "rejected" ? "Marked as not passed." : "Check cleared.", ["/society"], "Could not save the check.");
}
export async function saveReviewNotes(membershipId: string, notes: string): Promise<ActionResult> {
  const r = await reviewer();
  if (!r.ok) return fail(r.error);
  if (!uuidSchema.safeParse(membershipId).success || typeof notes !== "string" || notes.length > 2000) return fail("Keep the notes under 2,000 characters.");
  return call({}, "society_save_notes", { p_membership_id: membershipId, p_notes: notes }, "Notes saved.", ["/society"], "Could not save the notes.");
}
const DECIDED = { approve: "Approved. Our team can now give them jobs.", reject: "Not approved. They've been told why.", suspend: "Approval paused. They can't get jobs.", reinstate: "Approval restored.", revoke: "Approval withdrawn.", reopen: "Checks started again." };
export async function decideMembership(input: unknown): Promise<ActionResult> {
  const r = await reviewer();
  if (!r.ok) return fail(r.error);
  const p = decideSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  return call({}, "society_decide", { p_membership_id: v.membershipId, p_action: v.action, p_reason: v.reason }, DECIDED[v.action], ["/society", "/admin"], "Could not save the decision.");
}
/** A one-minute link. The database checks the reviewer and logs the view. */
export async function openSocietyDocument(documentId: string): Promise<ActionResult<{ url: string }>> {
  const r = await reviewer();
  if (!r.ok) return fail(r.error);
  if (!uuidSchema.safeParse(documentId).success) return fail("Unknown document.");
  const supabase = await createClient();
  const { data: path, error } = await supabase.rpc("society_open_document", { p_document_id: documentId });
  if (error) return fromDbError(error, "Could not open the document.");
  const { data } = await supabase.storage.from("pro-documents").createSignedUrl(path as string, 60);
  return data?.signedUrl ? { ok: true, data: { url: data.signedUrl } } : fail("Could not open the document.");
}
export async function reviewSocietyDocument(documentId: string, state: "verified" | "rejected", note?: string): Promise<ActionResult> {
  const r = await reviewer();
  if (!r.ok) return fail(r.error);
  if (!uuidSchema.safeParse(documentId).success || !["verified", "rejected"].includes(state)) return fail("Unknown document.");
  if (state === "rejected" && (note ?? "").trim().length < 3) return fail("Say what is wrong with it. The Pro will see this.");
  return call({}, "review_pro_document", { p_document_id: documentId, p_state: state, p_note: note?.trim() || null }, state === "verified" ? "Document accepted." : "Document rejected.", ["/society"], "Could not review the document.");
}

// --- Asking to be a society's admin ----------------------------------------------
export async function requestSocietyAccess(input: unknown): Promise<ActionResult> {
  const p = societyAccessSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  const fresh = v.society === "new";
  return call({}, "request_society_access", { p_society_id: fresh ? null : v.society, p_name: fresh ? v.name : null, p_area: fresh ? v.area : null, p_city: fresh ? v.city : null, p_pincode: fresh ? v.pincode : null, p_contact_name: v.contactName, p_position: v.position, p_phone: v.phone },
    "Sent. We'll check it and let you in.", ["/not-society"], "Could not send your request.");
}
export async function decideSocietyAccess(input: unknown): Promise<ActionResult> {
  const p = societyDecisionSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  return call({ anyOf: ["societies.manage"] }, "decide_society_access", { p_request_id: v.id, p_approve: v.approve, p_reason: v.reason || null }, v.approve ? "Approved. Their society page is open now." : "Rejected. They've been told why.", ["/admin", "/pro"], "Could not save your decision.");
}

// --- Platform staff ------------------------------------------------------------
export async function saveSociety(input: unknown): Promise<ActionResult> {
  const p = societySchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  return call({ anyOf: ["societies.manage"] }, "save_society", { p_id: v.id, p_name: v.name, p_area: v.area, p_city: v.city, p_pincode: v.pincode, p_address: v.address, p_active: v.active }, "Society saved.", ["/admin"], "Could not save the society.");
}
export async function setSocietyAdmin(input: unknown): Promise<ActionResult> {
  const p = societyAdminSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  return call({ anyOf: ["societies.manage"] }, "set_society_admin", { p_society_id: v.societyId, p_email: v.email, p_active: v.active }, v.active ? "They can now approve Pros for this society." : "Removed. They can no longer open this society.", ["/admin"], "Could not change the society's admin.");
}
export async function saveCheckItem(input: unknown): Promise<ActionResult> {
  const p = checkItemSchema.safeParse(input);
  if (!p.success) return fromZod(p.error);
  const v = p.data;
  updateTag("catalogue"); // the public page lists these checks
  return call({ anyOf: ["societies.manage"] }, "save_verification_item", { p_key: v.key, p_label: v.label, p_help: v.help, p_required: v.required, p_active: v.active, p_order: v.order, p_critical: v.critical }, "Checklist saved.", ["/admin"], "Could not save the check.");
}
