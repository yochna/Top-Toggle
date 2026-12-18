"use server";

import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { verifyAdminSession } from "@/lib/auth/adminAuth";
import { JobStatus, ServiceType, JobExpense, JobIssue, JobPhoto } from "@/types/database";
import { getJobPhotos } from "@/lib/storage/jobPhotos";
import { resolveOperatorStatus, isAllowedStatusChange, getStepIndex } from "@/lib/jobs/workflow";
import { notifyCustomerJobDone } from "@/lib/jobs/dispatch";

export interface AdminJobView {
  id: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  society_name: string;
  flat_no: string;
  service: ServiceType;
  description: string;
  status: JobStatus;
  is_emergency: boolean;
  pro_id?: string | null;
  pro_name?: string | null;
  pro_phone?: string | null;
  estimate_amount?: number | null;
  final_amount?: number | null;
  parts_amount?: number | null;
  handling_fee?: number | null;
  requested_slot?: string | null;
  created_at: string;
  expenses?: JobExpense[];
  issues?: JobIssue[];
  photos?: JobPhoto[];
}

export async function fetchAdminJobsAction(): Promise<{ success: boolean; jobs: AdminJobView[]; error?: string }> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, jobs: [], error: auth.error || "Unauthorized" };
    }

    const supabase = getAdminSupabaseClient();

    const { data: dbJobs, error } = await supabase
      .from("job")
      .select(`
        id,
        customer_id,
        service,
        description,
        status,
        requested_slot,
        pro_id,
        is_emergency,
        estimate_amount,
        final_amount,
        parts_amount,
        handling_fee,
        created_at,
        customer:customer_id (
          id,
          name,
          phone,
          flat_no,
          society:society_id (
            name
          )
        ),
        pro:pro_id (
          id,
          name,
          phone
        ),
        expenses:job_expense (*),
        issues:job_issue (*),
        photos:job_photo (*)
      `)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("fetchAdminJobsAction query failed:", error);
      return { success: false, jobs: [], error: "Could not load jobs from the database. Please try again." };
    }
    if (!dbJobs || dbJobs.length === 0) {
      return { success: true, jobs: [] };
    }

    const mappedJobs: AdminJobView[] = await Promise.all(
      (dbJobs as any[]).map(async (j) => {
        const cust = j.customer || {};
        const soc = cust.society || {};
        const pro = j.pro || {};
        let jobPhotos = (j.photos || []) as JobPhoto[];
        if (jobPhotos.length === 0) {
          jobPhotos = await getJobPhotos(j.id);
        }

        return {
          id: j.id,
          customer_id: j.customer_id,
          customer_name: cust.name || "Resident",
          customer_phone: cust.phone || "—",
          society_name: soc.name || "NIBM",
          flat_no: cust.flat_no || "—",
          service: j.service,
          description: j.description,
          status: j.status,
          is_emergency: j.is_emergency ?? false,
          pro_id: j.pro_id,
          pro_name: pro.name || null,
          pro_phone: pro.phone || null,
          estimate_amount: j.estimate_amount,
          final_amount: j.final_amount,
          parts_amount: j.parts_amount,
          handling_fee: j.handling_fee,
          requested_slot: j.requested_slot,
          created_at: j.created_at,
          expenses: (j.expenses || []) as JobExpense[],
          issues: (j.issues || []) as JobIssue[],
          photos: jobPhotos,
        };
      })
    );

    return { success: true, jobs: mappedJobs };
  } catch (err: any) {
    console.error("fetchAdminJobsAction failed:", err);
    return { success: false, jobs: [], error: "Could not load jobs from the database. Please try again." };
  }
}

export async function updateJobStatusAction(
  jobId: string,
  newStatus: JobStatus
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, error: auth.error || "Unauthorized" };
    }

    const supabase = getAdminSupabaseClient();

    const { data: currentJob } = await (supabase.from("job") as any)
      .select("status")
      .eq("id", jobId)
      .maybeSingle();

    const currentStatus = (currentJob as any)?.status as JobStatus | undefined;
    if (!currentStatus) {
      return { success: false, error: "Job not found." };
    }
    if (!isAllowedStatusChange(currentStatus, newStatus)) {
      return { success: false, error: "That step is not allowed from the current stage." };
    }

    const { error } = await (supabase.from("job") as any)
      .update({ status: newStatus })
      .eq("id", jobId);

    if (error) {
      return { success: false, error: error.message };
    }

    if (getStepIndex(newStatus) >= 4 && getStepIndex(currentStatus) < 4) {
      await notifyCustomerJobDone(supabase, jobId);
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Could not update job status." };
  }
}

function cleanPhoneStr(phone: string): string {
  return phone.replace(/[^0-9]/g, "").slice(-10);
}

export async function updateJobDetailsAction(
  jobId: string,
  data: {
    status?: JobStatus;
    pro_id?: string | null;
    estimate_amount?: number | null;
    final_amount?: number | null;
    parts_amount?: number | null;
    handling_fee?: number | null;
  }
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, error: auth.error || "Unauthorized" };
    }

    const supabase = getAdminSupabaseClient();

    // Read current status so we can enforce the shared workflow.
    const { data: currentJob } = await (supabase.from("job") as any)
      .select("status")
      .eq("id", jobId)
      .maybeSingle();

    const currentStatus = (currentJob as any)?.status as JobStatus | undefined;
    if (!currentStatus) {
      return { success: false, error: "Job not found." };
    }

    const newStatus = resolveOperatorStatus(currentStatus, {
      status: data.status,
      estimateAmount: data.estimate_amount,
      proId: data.pro_id,
    });
    if (!newStatus) {
      return { success: false, error: "That step is not allowed from the current stage." };
    }

    const payloadToUpdate = {
      ...data,
      status: newStatus,
    };

    const { error } = await (supabase.from("job") as any)
      .update(payloadToUpdate)
      .eq("id", jobId);

    if (error) {
      return { success: false, error: error.message };
    }

    if (getStepIndex(newStatus) >= 4 && getStepIndex(currentStatus) < 4) {
      await notifyCustomerJobDone(supabase, jobId);
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}
