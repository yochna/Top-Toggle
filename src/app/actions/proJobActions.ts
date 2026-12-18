"use server";

import { verifyProSession } from "@/lib/auth/proAuth";
import { getAdminSupabaseClient } from "@/lib/supabase/server";
import {
  Job,
  JobStatus,
  JobExpense,
  JobIssue,
  JobIssueCategory,
  JobIssueSeverity,
  Customer,
  Society,
  JobPhoto,
} from "@/types/database";
import { getJobPhotos } from "@/lib/storage/jobPhotos";
import { allowedProStatuses, autoStatusFromDetails, isAllowedStatusChange } from "@/lib/jobs/workflow";

export interface ProJobWithDetails extends Job {
  customer?: Customer;
  society?: Society;
  expenses?: JobExpense[];
  issues?: JobIssue[];
  photos?: JobPhoto[];
}

const CLAIMABLE_STATUSES: JobStatus[] = [
  "New",
  "Contacted",
  "Estimated",
  "Approved",
  "Scheduled",
  "Rescheduled",
];

/** IDs that belong to the signed-in technician (session ID + exact phone match). */
async function resolveOwnProIds(
  supabase: ReturnType<typeof getAdminSupabaseClient>,
  sessionPro: { proId: string; phone: string; name: string }
): Promise<string[]> {
  const ids = new Set<string>();
  if (sessionPro.proId) ids.add(sessionPro.proId);
  const clean = (sessionPro.phone || "").replace(/[^0-9]/g, "").slice(-10);
  if (clean.length === 10) {
    const { data } = await supabase.from("pro").select("id, phone").eq("active", true);
    (data || []).forEach((p: any) => {
      if ((p.phone || "").replace(/[^0-9]/g, "").slice(-10) === clean) ids.add(p.id);
    });
  }
  return Array.from(ids);
}

async function assertOwnedJob(
  supabase: ReturnType<typeof getAdminSupabaseClient>,
  sessionPro: { proId: string; phone: string; name: string },
  jobId: string
): Promise<{ ok: boolean; error?: string }> {
  const ownIds = new Set<string>(await resolveOwnProIds(supabase, sessionPro));
  const { data, error } = await supabase
    .from("job")
    .select("pro_id")
    .eq("id", jobId)
    .maybeSingle();
  if (error || !data) return { ok: false, error: "This job no longer exists." };
  const proId = (data as any).pro_id;
  if (!proId || !ownIds.has(proId)) return { ok: false, error: "This job is not assigned to you." };
  return { ok: true };
}

/**
 * Fetches all jobs assigned to the currently logged in technician
 */
export async function fetchProAssignedJobsAction(): Promise<{
  success: boolean;
  jobs: ProJobWithDetails[];
  error?: string;
}> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, jobs: [], error: "Unauthorized technician session." };
    }

    const supabase = getAdminSupabaseClient();

    const candidateProIds = await resolveOwnProIds(supabase, auth.pro);
    if (candidateProIds.length === 0) {
      return { success: false, jobs: [], error: "Could not verify your technician record. Please sign in again." };
    }

    const { data: dbJobs, error } = await supabase
      .from("job")
      .select(`
        *,
        customer:customer_id (
          *,
          society:society_id (*)
        ),
        expenses:job_expense (*),
        photos:job_photo (*)
      `)
      .in("pro_id", Array.from(candidateProIds))
      .order("created_at", { ascending: false });

    if (error) {
      console.error("fetchProAssignedJobsAction query failed:", error);
      return { success: false, jobs: [], error: "Could not load assigned jobs. Please try again." };
    }

    const enriched: ProJobWithDetails[] = await Promise.all(
      (dbJobs || []).map(async (job: any) => {
        const cust = job.customer || undefined;
        const soc = cust?.society || undefined;
        let jobPhotos = (job.photos || []) as JobPhoto[];
        if (jobPhotos.length === 0) {
          jobPhotos = await getJobPhotos(job.id);
        }
        return {
          ...job,
          customer: cust,
          society: soc,
          photos: jobPhotos,
          expenses: (job.expenses || []) as JobExpense[],
        };
      })
    );

    return { success: true, jobs: enriched };
  } catch (err: any) {
    console.error("fetchProAssignedJobsAction failed:", err);
    return { success: false, jobs: [], error: "Could not load assigned jobs. Please try again." };
  }
}
/**
 * Unassigned jobs a technician can claim directly — no admin dispatch needed.
 * Only jobs matching the technician's service are shown.
 */
export async function fetchProOpenJobsAction(): Promise<{
  success: boolean;
  jobs: ProJobWithDetails[];
  error?: string;
}> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, jobs: [], error: "Unauthorized technician session." };
    }

    const supabase = getAdminSupabaseClient();
    const service = auth.pro.service;

    const { data: dbJobs, error } = await supabase
      .from("job")
      .select(`
        *,
        customer:customer_id (
          *,
          society:society_id (*)
        ),
        photos:job_photo (*)
      `)
      .is("pro_id", null)
      .eq("service", service)
      .in("status", CLAIMABLE_STATUSES)
      .order("is_emergency", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      console.error("fetchProOpenJobsAction query failed:", error);
      return { success: false, jobs: [], error: "Could not load available jobs. Please try again." };
    }

    const enriched: ProJobWithDetails[] = await Promise.all(
      (dbJobs || []).map(async (job: any) => {
        const cust = job.customer || undefined;
        const soc = cust?.society || undefined;
        let jobPhotos = (job.photos || []) as JobPhoto[];
        if (jobPhotos.length === 0) jobPhotos = await getJobPhotos(job.id);
        return {
          ...job,
          customer: cust,
          society: soc,
          photos: jobPhotos,
        };
      })
    );

    return { success: true, jobs: enriched };
  } catch (err: any) {
    console.error("fetchProOpenJobsAction failed:", err);
    return { success: false, jobs: [], error: "Could not load available jobs. Please try again." };
  }
}

/** Claims an unassigned job for the signed-in technician (self-serve assignment). */
export async function claimProJobAction(
  jobId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, error: "Unauthorized technician session." };
    }

    const sessionPro = auth.pro;
    const supabase = getAdminSupabaseClient();
    const ownIds = await resolveOwnProIds(supabase, sessionPro);
    if (ownIds.length === 0) {
      return { success: false, error: "Could not verify your technician record. Please sign in again." };
    }

    const { data: pros } = await supabase
      .from("pro")
      .select("id, service, active")
      .in("id", ownIds);
    const eligible = ((pros || []) as any[]).find(
      (p: any) => p.active === true && p.service === sessionPro.service
    ) as any;
    if (!eligible) {
      return { success: false, error: "Your account is inactive or not registered for this service." };
    }

    const { data: jobData, error: jobErr } = await supabase
      .from("job")
      .select("id, service, status, pro_id")
      .eq("id", jobId)
      .maybeSingle();

    if (jobErr || !jobData) {
      return { success: false, error: "This job is no longer available." };
    }
    const job = jobData as any;

    if (job.pro_id) {
      return { success: false, error: "Someone else already took this job." };
    }
    if (job.service !== sessionPro.service) {
      return { success: false, error: "This job is for a different service." };
    }
    if (!CLAIMABLE_STATUSES.includes(job.status as JobStatus)) {
      return { success: false, error: "This job can no longer be claimed." };
    }

    const claimedProId = String(eligible.id);
    const nextStatus = autoStatusFromDetails(job.status as JobStatus, { proId: claimedProId });

    // The .is("pro_id", null) guard makes the claim atomic across concurrent clicks.
    const { data: updated, error: updateError } = await (supabase.from("job") as any)
      .update({ pro_id: claimedProId, status: nextStatus })
      .eq("id", jobId)
      .is("pro_id", null)
      .select("id")
      .maybeSingle();

    if (updateError || !updated) {
      return { success: false, error: "Someone else already took this job." };
    }

    return { success: true };
  } catch {
    return { success: false, error: "Couldn't claim this job right now. Please try again." };
  }
}

export async function fetchProJobDetailAction(jobId: string): Promise<{
  success: boolean;
  job?: ProJobWithDetails;
  error?: string;
}> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, error: "Unauthorized technician session." };
    }

    const supabase = getAdminSupabaseClient();
    const allowedProIds = new Set<string>(await resolveOwnProIds(supabase, auth.pro));

    const { data: jobData, error: jobErr } = await supabase
      .from("job")
      .select(`
        *,
        customer:customer_id (
          *,
          society:society_id (*)
        ),
        expenses:job_expense (*),
        issues:job_issue (*),
        photos:job_photo (*)
      `)
      .eq("id", jobId)
      .maybeSingle();

    if (jobErr) {
      console.error("fetchProJobDetailAction query failed:", jobErr);
      return { success: false, error: "Could not load this job. Please try again." };
    }
    if (!jobData) {
      return { success: false, error: "This job no longer exists." };
    }

    const rawJob = jobData as any;
    if (!rawJob.pro_id || !allowedProIds.has(rawJob.pro_id)) {
      return { success: false, error: "Claim this job from Available Jobs before opening it." };
    }

    const cust = rawJob.customer || undefined;
    const soc = cust?.society || undefined;
    let jobPhotos = (rawJob.photos || []) as JobPhoto[];
    if (jobPhotos.length === 0) {
      jobPhotos = await getJobPhotos(rawJob.id);
    }

    return {
      success: true,
      job: {
        ...rawJob,
        customer: cust,
        society: soc,
        photos: jobPhotos,
        expenses: (rawJob.expenses || []) as JobExpense[],
        issues: (rawJob.issues || []) as JobIssue[],
      },
    };
  } catch (err: any) {
    console.error("fetchProJobDetailAction failed:", err);
    return { success: false, error: "Could not load this job. Please try again." };
  }
}
export async function updateProJobStatusAction(
  jobId: string,
  newStatus: JobStatus
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, error: "Unauthorized technician session." };
    }

    const supabase = getAdminSupabaseClient();
    const allowedProIds = new Set<string>(await resolveOwnProIds(supabase, auth.pro));

    const { data: existingJob, error: lookupError } = await supabase
      .from("job")
      .select("pro_id, status")
      .eq("id", jobId)
      .maybeSingle();

    if (lookupError) {
      return { success: false, error: "Could not verify this job right now. Please try again." };
    }
    if (!existingJob) {
      return { success: false, error: "This job no longer exists." };
    }

    const rawExisting = existingJob as any;
    if (!rawExisting.pro_id || !allowedProIds.has(rawExisting.pro_id)) {
      return { success: false, error: "This job is not assigned to you." };
    }

    const currentStatus = rawExisting.status as JobStatus;
    if (
      !allowedProStatuses(currentStatus).includes(newStatus) ||
      !isAllowedStatusChange(currentStatus, newStatus)
    ) {
      return { success: false, error: "That step is not allowed from the current stage." };
    }

    const { error } = await (supabase.from("job") as any)
      .update({ status: newStatus })
      .eq("id", jobId);

    if (error) {
      return { success: false, error: "Could not update the job status. Please try again." };
    }

    return { success: true };
  } catch (err: any) {
    console.error("updateProJobStatusAction failed:", err);
    return { success: false, error: "Could not update the job status. Please try again." };
  }
}
export async function addJobExpenseAction(
  jobId: string,
  expense: {
    item_name: string;
    quantity: number;
    unit_price: number;
    receipt_photo_url?: string;
    notes?: string;
  }
): Promise<{ success: boolean; expense?: JobExpense; error?: string }> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, error: "Unauthorized technician session." };
    }

    const proId = auth.pro.proId;
    const qty = Math.max(1, Number(expense.quantity) || 1);
    const unitPrice = Math.max(0, Number(expense.unit_price) || 0);
    const totalPrice = qty * unitPrice;

    if (!expense.item_name?.trim()) {
      return { success: false, error: "Item name/description is required." };
    }

    if (totalPrice <= 0) {
      return { success: false, error: "Please enter a valid price for the spare part." };
    }

    try {
      const supabase = getAdminSupabaseClient();
      const ownership = await assertOwnedJob(supabase, auth.pro, jobId);
      if (!ownership.ok) return { success: false, error: ownership.error };

      const { data: createdExp, error: expErr } = await (supabase.from("job_expense") as any)
        .insert({
          job_id: jobId,
          pro_id: proId,
          item_name: expense.item_name.trim(),
          quantity: qty,
          unit_price: unitPrice,
          total_price: totalPrice,
          receipt_photo_url: expense.receipt_photo_url || null,
          notes: expense.notes?.trim() || null,
        })
        .select("*")
        .single();

      if (expErr) {
        return { success: false, error: expErr.message };
      }

      // Re-sum all expenses for this job
      const { data: allExpenses } = await supabase
        .from("job_expense")
        .select("total_price")
        .eq("job_id", jobId);

      const newPartsTotal = (allExpenses || []).reduce(
        (sum: number, row: any) => sum + (Number(row.total_price) || 0),
        0
      );

      // Fetch current job to recalculate final_amount
      const { data: jobRow } = await supabase
        .from("job")
        .select("estimate_amount, handling_fee")
        .eq("id", jobId)
        .single();

      const rawJobRow = jobRow as any;
      const labor = Number(rawJobRow?.estimate_amount) || 250;
      const handling = Number(rawJobRow?.handling_fee) || 30;
      const finalAmount = labor + newPartsTotal + handling;

      await (supabase.from("job") as any)
        .update({
          parts_amount: newPartsTotal,
          final_amount: finalAmount,
        })
        .eq("id", jobId);

      return { success: true, expense: createdExp as JobExpense };
    } catch {
      return { success: false, error: "Could not save the expense. Please try again." };
    }
  } catch (err: any) {
    console.error("addJobExpenseAction failed:", err);
    return { success: false, error: "Could not save the expense. Please try again." };
  }
}

/**
 * Removes an expense item from a job
 */
export async function deleteJobExpenseAction(
  jobId: string,
  expenseId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, error: "Unauthorized technician session." };
    }

    try {
      const supabase = getAdminSupabaseClient();
      const ownership = await assertOwnedJob(supabase, auth.pro, jobId);
      if (!ownership.ok) return { success: false, error: ownership.error };
      await supabase.from("job_expense").delete().eq("id", expenseId);

      // Re-sum expenses
      const { data: allExpenses } = await supabase
        .from("job_expense")
        .select("total_price")
        .eq("job_id", jobId);

      const newPartsTotal = (allExpenses || []).reduce(
        (sum: number, row: any) => sum + (Number(row.total_price) || 0),
        0
      );

      const { data: jobRow } = await supabase
        .from("job")
        .select("estimate_amount, handling_fee")
        .eq("id", jobId)
        .single();

      const rawJobRow = jobRow as any;
      const labor = Number(rawJobRow?.estimate_amount) || 250;
      const handling = Number(rawJobRow?.handling_fee) || 30;
      const finalAmount = labor + newPartsTotal + handling;

      await (supabase.from("job") as any)
        .update({
          parts_amount: newPartsTotal,
          final_amount: finalAmount,
        })
        .eq("id", jobId);

      return { success: true };
    } catch (err: any) {
      console.error("deleteJobExpenseAction failed:", err);
      return { success: false, error: "Could not remove the expense item. Please try again." };
    }
  } catch (err: any) {
    console.error("deleteJobExpenseAction failed:", err);
    return { success: false, error: "Could not remove the expense item. Please try again." };
  }
}

/**
 * Submits an operational issue / blocker for a job
 */
export async function reportJobIssueAction(
  jobId: string,
  issue: {
    category: JobIssueCategory;
    severity: JobIssueSeverity;
    description: string;
    photo_url?: string;
  }
): Promise<{ success: boolean; issue?: JobIssue; error?: string }> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, error: "Unauthorized technician session." };
    }

    const proId = auth.pro.proId;

    if (!issue.description?.trim()) {
      return { success: false, error: "Please provide a description of the issue." };
    }

    try {
      const supabase = getAdminSupabaseClient();
      const ownership = await assertOwnedJob(supabase, auth.pro, jobId);
      if (!ownership.ok) return { success: false, error: ownership.error };

      const { data: createdIssue, error: issueErr } = await (supabase.from("job_issue") as any)
        .insert({
          job_id: jobId,
          pro_id: proId,
          category: issue.category,
          severity: issue.severity,
          description: issue.description.trim(),
          photo_url: issue.photo_url || null,
        })
        .select("*")
        .single();

      if (issueErr) {
        return { success: false, error: issueErr.message };
      }

      // If issue is blocking, mark status as Partial / Rescheduled so dispatch intervenes
      if (issue.severity === "blocking") {
        await (supabase.from("job") as any)
          .update({ status: "Partial" })
          .eq("id", jobId);
      }

      return { success: true, issue: createdIssue as JobIssue };
    } catch (err: any) {
      console.error("reportJobIssueAction failed:", err);
      return { success: false, error: "Could not record the issue. Please try again." };
    }
  } catch (err: any) {
    console.error("reportJobIssueAction failed:", err);
    return { success: false, error: "Could not record the issue. Please try again." };
  }
}
