"use server";

import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { verifyAdminSession } from "@/lib/auth/adminAuth";
import { Customer, Job, JobStatus, ServiceType } from "@/types/database";
import { getStepIndex } from "@/lib/jobs/workflow";

export interface CustomerWithHistory extends Customer {
  society_name: string;
  total_jobs: number;
  active_jobs_count: number;
  last_job_date?: string | null;
  jobs: {
    id: string;
    service: ServiceType;
    status: JobStatus;
    description: string;
    is_emergency: boolean;
    created_at: string;
    final_amount?: number | null;
    pro_name?: string | null;
  }[];
  consent_record?: {
    purpose: string;
    text_version: string;
    created_at: string;
  } | null;
}

export async function fetchAdminCustomersAction(): Promise<{
  success: boolean;
  customers: CustomerWithHistory[];
  error?: string;
}> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, customers: [], error: auth.error || "Unauthorized" };
    }

    const supabase = getAdminSupabaseClient();

    const { data: dbCustomers, error } = await supabase
      .from("customer")
      .select(`
        id,
        phone,
        name,
        flat_no,
        society_id,
        whatsapp_opt_in,
        created_at,
        society:society_id (
          id,
          name,
          area
        ),
        jobs:job (
          id,
          service,
          status,
          description,
          is_emergency,
          final_amount,
          estimate_amount,
          created_at,
          pro:pro_id (
            name
          )
        ),
        consent:consent_record (
          purpose,
          text_version,
          created_at
        )
      `)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("fetchAdminCustomersAction query failed:", error);
      return { success: false, customers: [], error: "Could not load customers from the database. Please try again." };
    }

    const mappedCustomers: CustomerWithHistory[] = (dbCustomers as any[]).map((c) => {
      const soc = c.society || {};
      const jobList = Array.isArray(c.jobs) ? c.jobs : [];
      const consentList = Array.isArray(c.consent) ? c.consent : [];

      const activeJobsCount = jobList.filter((j: any) => {
        const stage = getStepIndex(j.status as JobStatus);
        return stage >= 0 && stage < 4;
      }).length;

      return {
        id: c.id,
        phone: c.phone,
        name: c.name,
        flat_no: c.flat_no || "—",
        society_id: c.society_id,
        society_name: soc.name || "NIBM Resident",
        whatsapp_opt_in: c.whatsapp_opt_in ?? true,
        created_at: c.created_at,
        total_jobs: jobList.length,
        active_jobs_count: activeJobsCount,
        last_job_date: jobList.length > 0 ? jobList[0].created_at : null,
        jobs: jobList.map((j: any) => ({
          id: j.id,
          service: j.service,
          status: j.status,
          description: j.description,
          is_emergency: j.is_emergency ?? false,
          created_at: j.created_at,
          final_amount: j.final_amount ?? j.estimate_amount ?? null,
          pro_name: j.pro?.name || null,
        })),
        consent_record: consentList.length > 0 ? consentList[0] : null,
      };
    });

    return { success: true, customers: mappedCustomers };
  } catch (err: any) {
    console.error("fetchAdminCustomersAction error:", err);
    return { success: false, customers: [], error: "Could not load customers from the database. Please try again." };
  }
}

/**
 * DPDP Act 2023 Right to Erasure Handler with Statutory Financial Audit Protection
 * 
 * Rules:
 * 1. If customer has active jobs in field (New, Assigned, In Progress, etc.), prevent deletion until tickets are resolved.
 * 2. If customer has completed/paid jobs with financial transactions, PII (name, phone, flat_no) is scrubbed/anonymized 
 *    per DPDP Right to Erasure, while preserving payment audit ledgers and job IDs required for tax/statutory audit.
 * 3. If customer has no payment records or jobs, full deletion is executed.
 */
export async function deleteCustomerAction(
  customerId: string
): Promise<{ success: boolean; error?: string; message?: string }> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, error: auth.error || "Unauthorized" };
    }

    const supabase = getAdminSupabaseClient();

    // 1. Fetch customer jobs to check for active vs settled jobs
    const { data: customerJobs, error: jobsError } = await supabase
      .from("job")
      .select("id, status, description")
      .eq("customer_id", customerId);

    if (jobsError) {
      return { success: false, error: jobsError.message };
    }

    const hasActiveJobs = (customerJobs || []).some((j: any) => {
      const stage = getStepIndex(j.status as JobStatus);
      return stage >= 0 && stage < 4;
    });

    if (hasActiveJobs) {
      return {
        success: false,
        error: "Cannot erase resident record while service tickets are actively in progress. Please close or cancel active tickets before fulfilling erasure.",
      };
    }

    const hasCompletedOrPaidJobs = (customerJobs || []).some(
      (j: any) =>
        j.status === "Done" ||
        j.status === "Paid" ||
        j.status === "Warranty" ||
        j.status === "Closed"
    );

    // 2. If customer has historical completed or paid jobs, perform DPDP PII Anonymization
    // preserving statutory accounting records (GST/UPI transaction logs)
    if (hasCompletedOrPaidJobs) {
      const anonymizedPhone = `ERASED_${customerId.slice(0, 8)}_${Date.now().toString().slice(-4)}`;

      // A. Scrub customer PII
      const { error: scrubError } = await (supabase.from("customer") as any)
        .update({
          name: "Redacted (DPDP Erased)",
          phone: anonymizedPhone,
          flat_no: null,
          whatsapp_opt_in: false,
        })
        .eq("id", customerId);

      if (scrubError) {
        return { success: false, error: scrubError.message };
      }

      // B. Anonymize resident identifiers in job descriptions
      for (const job of (customerJobs as any[]) || []) {
        await (supabase.from("job") as any)
          .update({
            description: `[Redacted Customer - DPDP Right to Erasure Fulfilled] ${String(job.description || "").replace(/\[.*?\]\s*/g, "")}`,
          })
          .eq("id", job.id);
      }

      // C. Update consent record
      await (supabase.from("consent_record") as any).insert({
        customer_id: customerId,
        purpose: "dpdp_erasure_fulfilled",
        text_version: "DPDP-RightToErasure-Executed",
      });

      return {
        success: true,
        message: "Customer PII redacted and anonymized under DPDP Act 2023. Financial payment ledgers retained for statutory accounting audit.",
      };
    }

    // 3. If customer has no completed/paid jobs (e.g. leads only), full database delete is safe
    const { error } = await (supabase.from("customer") as any)
      .delete()
      .eq("id", customerId);

    if (error) {
      return { success: false, error: error.message };
    }

    return {
      success: true,
      message: "Customer record erased permanently from registry.",
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}
