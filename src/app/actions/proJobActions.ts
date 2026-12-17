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
import { allowedProStatuses, isAllowedStatusChange } from "@/lib/jobs/workflow";

export interface ProJobWithDetails extends Job {
  customer?: Customer;
  society?: Society;
  expenses?: JobExpense[];
  issues?: JobIssue[];
  photos?: JobPhoto[];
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
    const proId = auth.pro.proId;

    // Resolve every ID that may reference this technician (UUID vs legacy IDs).
    const candidateProIds = new Set<string>();
    if (proId) candidateProIds.add(proId);

    const cleanInput = auth.pro.phone.replace(/[^0-9]/g, "").slice(-10);
    const { data: matchedPros, error: proLookupError } = await supabase
      .from("pro")
      .select("id, name, phone")
      .or(`name.ilike.%${auth.pro.name}%,phone.ilike.%${cleanInput}%`);

    if (proLookupError) {
      return { success: false, jobs: [], error: "Could not verify your technician record. Please try again." };
    }
    matchedPros?.forEach((p: any) => candidateProIds.add(p.id));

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
    const proId = auth.pro.proId;

    const cleanInput = auth.pro.phone.replace(/[^0-9]/g, "").slice(-10);
    const { data: matchedPros } = await supabase
      .from("pro")
      .select("id, name, phone")
      .or(`name.ilike.%${auth.pro.name}%,phone.ilike.%${cleanInput}%`);

    const allowedProIds = new Set<string>([proId]);
    matchedPros?.forEach((p: any) => allowedProIds.add(p.id));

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
    if (rawJob.pro_id && !allowedProIds.has(rawJob.pro_id)) {
      return { success: false, error: "This job is assigned to another technician." };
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
    const proId = auth.pro.proId;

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
    if (rawExisting.pro_id && rawExisting.pro_id !== proId) {
      return { success: false, error: "This job is assigned to another technician." };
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
