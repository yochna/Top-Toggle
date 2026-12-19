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
import { allowedProStatuses, getStepIndex, isAllowedStatusChange, isCancelled } from "@/lib/jobs/workflow";
import {
  acceptOfferForPro,
  CLAIMABLE_STATUSES,
  createJobNotification,
  declineOfferForPro,
  ensureActiveOffer,
  getCompletionPin,
  notifyCustomerJobDone,
  PLATFORM_FEE,
} from "@/lib/jobs/dispatch";

export interface ProJobOffer {
  id: string;
  pro_id: string;
  status: string;
  expires_at: string;
}

export interface ProJobWithDetails extends Job {
  customer?: Customer;
  society?: Society;
  expenses?: JobExpense[];
  issues?: JobIssue[];
  photos?: JobPhoto[];
  offer?: ProJobOffer | null;
}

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
 * Requests currently offered to this technician. Offers are made highest-rated
 * first for 5 minutes each; expired/declined offers automatically move on.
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
    const ownIds = await resolveOwnProIds(supabase, auth.pro);

    // Advance any stale offers and any jobs created before the queue existed.
    const { data: unassigned, error: unassignedError } = await supabase
      .from("job")
      .select("id")
      .is("pro_id", null)
      .in("status", CLAIMABLE_STATUSES)
      .order("created_at", { ascending: true })
      .limit(20);

    if (!unassignedError) {
      for (const row of (unassigned || []) as any[]) {
        try {
          await ensureActiveOffer(supabase, row.id);
        } catch {
          // Keep loading the rest of the queue.
        }
      }
    }

    const nowIso = new Date().toISOString();
    const offersResult = await (supabase.from("job_offer") as any)
      .select("id, job_id, pro_id, status, expires_at")
      .in("pro_id", ownIds)
      .eq("status", "pending")
      .gt("expires_at", nowIso)
      .order("expires_at", { ascending: true });

    if (offersResult.error) {
      if (String(offersResult.error.code) === "42P01") {
        return {
          success: false,
          jobs: [],
          error: "Dispatch queue is not set up yet. Please run the latest database migration.",
        };
      }
      console.error("fetchProOpenJobsAction offer query failed:", offersResult.error);
      return { success: false, jobs: [], error: "Could not load your requests. Please try again." };
    }

    const offers = (offersResult.data || []) as any[];
    const offerByJob = new Map<string, ProJobOffer>(
      offers.map((offer) => [offer.job_id, offer as ProJobOffer])
    );
    const jobIds = offers.map((offer) => offer.job_id);

    if (jobIds.length === 0) return { success: true, jobs: [] };

    const { data: dbJobs, error } = await (supabase.from("job") as any)
      .select(`
        *,
        customer:customer_id (
          *,
          society:society_id (*)
        ),
        photos:job_photo (*)
      `)
      .in("id", jobIds)
      .order("is_emergency", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      console.error("fetchProOpenJobsAction job query failed:", error);
      return { success: false, jobs: [], error: "Could not load your requests. Please try again." };
    }

    const enriched: ProJobWithDetails[] = await Promise.all(
      (dbJobs || []).map(async (job: any) => {
        const cust = job.customer || undefined;
        const soc = cust?.society || undefined;
        let jobPhotos = (job.photos || []) as JobPhoto[];
        if (jobPhotos.length === 0) jobPhotos = await getJobPhotos(job.id);
        return {
          ...job,
          // Offered jobs stay anonymous until the technician accepts.
          customer: undefined,
          society: soc,
          photos: jobPhotos,
          offer: offerByJob.get(job.id) || null,
        };
      })
    );

    return { success: true, jobs: enriched };
  } catch (err: any) {
    console.error("fetchProOpenJobsAction failed:", err);
    return { success: false, jobs: [], error: "Could not load available jobs. Please try again." };
  }
}

/** Accepts the 5-minute offer currently shown to this technician. */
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
      .select("id, service, active, accepting_requests")
      .in("id", ownIds);
    const eligible = ((pros || []) as any[]).find(
      (p: any) => p.active === true && p.service === sessionPro.service
    ) as any;
    if (!eligible) {
      return { success: false, error: "Your account is inactive or not registered for this service." };
    }

    const claimedProId = String(eligible.id);
    return await acceptOfferForPro(supabase, jobId, claimedProId);
  } catch {
    return { success: false, error: "Couldn't accept this request right now. Please try again." };
  }
}

/** Passes the current request to the next highest-rated technician. */
export async function declineProOfferAction(
  jobId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, error: "Unauthorized technician session." };
    }
    const supabase = getAdminSupabaseClient();
    const ownIds = await resolveOwnProIds(supabase, auth.pro);
    if (ownIds.length === 0) {
      return { success: false, error: "Could not verify your technician record." };
    }
    const claimedProId = ownIds[0];
    return await declineOfferForPro(supabase, jobId, claimedProId);
  } catch {
    return { success: false, error: "Couldn't decline this request right now." };
  }
}

/** Reads the technician's persisted availability for the duty toggle. */
export async function fetchProAvailabilityAction(): Promise<{
  success: boolean;
  accepting: boolean;
}> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) return { success: false, accepting: true };

    const supabase = getAdminSupabaseClient();
    const ownIds = await resolveOwnProIds(supabase, auth.pro);
    if (ownIds.length === 0) return { success: false, accepting: true };

    const { data, error } = await (supabase.from("pro") as any)
      .select("accepting_requests")
      .in("id", ownIds);

    if (error && String(error.code) !== "42703") return { success: false, accepting: true };
    const rows = (data || []) as any[];
    return {
      success: true,
      accepting: rows.length === 0 ? true : rows.some((row) => row.accepting_requests !== false),
    };
  } catch {
    return { success: false, accepting: true };
  }
}

/** Persists the technician's availability so dispatch skips paused technicians. */
export async function setProAcceptingRequestsAction(
  accepting: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, error: "Unauthorized technician session." };
    }
    const supabase = getAdminSupabaseClient();
    const ownIds = await resolveOwnProIds(supabase, auth.pro);
    if (ownIds.length === 0) return { success: false, error: "Technician record not found." };

    const { error } = await (supabase.from("pro") as any)
      .update({ accepting_requests: accepting })
      .in("id", ownIds);
    if (error) {
      return {
        success: false,
        error:
          String(error.code) === "42703"
            ? "Availability settings are not set up yet. Please run the latest database migration."
            : "Could not update your availability. Please try again.",
      };
    }
    return { success: true };
  } catch {
    return { success: false, error: "Could not update your availability. Please try again." };
  }
}

/** Customer PIN confirms the work is done before final settlement. */
export async function confirmCompletionPinAction(
  jobId: string,
  pin: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyProSession();
    if (!auth.authenticated || !auth.pro) {
      return { success: false, error: "Unauthorized technician session." };
    }
    const supabase = getAdminSupabaseClient();
    const ownership = await assertOwnedJob(supabase, auth.pro, jobId);
    if (!ownership.ok) return { success: false, error: ownership.error };

    const { data: jobData, error: jobErr } = await (supabase.from("job") as any)
      .select("status, customer_id, completion_pin_confirmed")
      .eq("id", jobId)
      .maybeSingle();
    if (jobErr || !jobData) return { success: false, error: "This job no longer exists." };

    const status = (jobData as any).status as JobStatus;
    if (getStepIndex(status) < 4) {
      return { success: false, error: "Mark the work as Done before entering the completion PIN." };
    }
    if ((jobData as any).completion_pin_confirmed) {
      return { success: true };
    }
    if (String(pin).trim() !== getCompletionPin(jobId)) {
      return { success: false, error: "That PIN doesn't match the customer's completion PIN." };
    }

    const { error: updateError } = await (supabase.from("job") as any)
      .update({ completion_pin_confirmed: true })
      .eq("id", jobId);
    if (updateError) {
      return {
        success: false,
        error:
          String(updateError.code) === "42703"
            ? "Completion PIN is not set up yet. Please run the latest database migration."
            : "Could not save completion confirmation. Please try again.",
      };
    }

    await createJobNotification(supabase, {
      jobId,
      recipientRole: "customer",
      recipientId: (jobData as any).customer_id,
      title: "Work completion confirmed",
      body: "Your technician entered the completion PIN you shared. You can now review the final bill and settle payment.",
      href: `/track/${jobId}`,
    });

    return { success: true };
  } catch (error: any) {
    console.error("confirmCompletionPinAction failed:", error?.message || error);
    return { success: false, error: "Could not confirm the PIN right now. Please try again." };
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
    const offerResult = await (supabase.from("job_offer") as any)
      .select("id, pro_id, status, expires_at")
      .eq("job_id", jobId)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const activeOffer = offerResult.error ? null : (offerResult.data as any);
    const isOfferedToMe = !!activeOffer && allowedProIds.has(activeOffer.pro_id);
    const isAssignedToMe = !!rawJob.pro_id && allowedProIds.has(rawJob.pro_id);

    if (!isAssignedToMe && !isOfferedToMe) {
      return {
        success: false,
        error: "This request is not available to you. Accept it from Requests for You first.",
      };
    }

    const soc = rawJob.customer?.society || undefined;
    let jobPhotos = (rawJob.photos || []) as JobPhoto[];
    if (jobPhotos.length === 0) {
      jobPhotos = await getJobPhotos(rawJob.id);
    }

    return {
      success: true,
      job: {
        ...rawJob,
        // An offered request never exposes the customer's name, number or flat.
        customer: isAssignedToMe ? rawJob.customer || undefined : undefined,
        society: soc,
        photos: jobPhotos,
        expenses: (rawJob.expenses || []) as JobExpense[],
        issues: (rawJob.issues || []) as JobIssue[],
        offer: activeOffer as ProJobOffer | null,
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

    // The customer must have paid the booking fee before the technician starts the visit.
    if (getStepIndex(newStatus) > getStepIndex(currentStatus) && !isCancelled(newStatus)) {
      const { data: fee } = await (supabase.from("platform_fee") as any)
        .select("status")
        .eq("job_id", jobId)
        .maybeSingle();
      if (fee && (fee as any).status === "recorded") {
        return {
          success: false,
          error: "Waiting for the customer to pay the ₹50 booking fee. You can start once it is paid.",
        };
      }
    }

    const { error } = await (supabase.from("job") as any)
      .update({ status: newStatus })
      .eq("id", jobId);

    if (error) {
      return { success: false, error: "Could not update the job status. Please try again." };
    }

    if (newStatus === "Done" && getStepIndex(currentStatus) < 4) {
      await notifyCustomerJobDone(supabase, jobId);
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
      const finalAmount = labor + newPartsTotal + handling; // booking fee is paid separately, upfront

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
      const finalAmount = labor + newPartsTotal + handling; // booking fee is paid separately, upfront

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
