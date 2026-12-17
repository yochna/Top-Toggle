"use server";

import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { verifyAdminSession } from "@/lib/auth/adminAuth";
import { Society } from "@/types/database";
import { JOB_STEPS } from "@/lib/jobs/workflow";

export interface AdminSocietyView extends Society {
  active_jobs_count?: number;
  total_residents_count?: number;
  contact_person?: string | null;
  contact_phone?: string | null;
  contact_role?: string | null;
  notes?: string | null;
}

export async function fetchAdminSocietiesAction(): Promise<{
  success: boolean;
  societies: AdminSocietyView[];
  error?: string;
}> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, societies: [], error: auth.error || "Unauthorized" };
    }

    const supabase = getAdminSupabaseClient();

    const { data: dbSocieties, error } = await supabase
      .from("society")
      .select("*")
      .order("name", { ascending: true });

    if (error) {
      console.error("fetchAdminSocietiesAction query failed:", error);
      return { success: false, societies: [], error: "Could not load societies from the database. Please try again." };
    }

    // Enhance with live resident counts and active jobs
    const enhanced: AdminSocietyView[] = await Promise.all(
      dbSocieties.map(async (soc: any) => {
        try {
          const { count: custCount } = await supabase
            .from("customer")
            .select("id", { count: "exact", head: true })
            .eq("society_id", soc.id);

          const { count: jobCount } = await supabase
            .from("job")
            .select("id, customer:customer_id!inner(society_id)", { count: "exact", head: true })
            .eq("customer.society_id", soc.id)
            .in(
              "status",
              JOB_STEPS.filter((step) => step.index >= 2 && step.index <= 3).flatMap(
                (step) => [...step.statuses]
              )
            );

          return {
            ...soc,
            total_residents_count: custCount || 0,
            active_jobs_count: jobCount || 0,
          };
        } catch {
          return soc as AdminSocietyView;
        }
      })
    );

    return { success: true, societies: enhanced };
  } catch (err: any) {
    console.error("fetchAdminSocietiesAction failed:", err);
    return { success: false, societies: [], error: "Could not load societies from the database. Please try again." };
  }
}

export async function addSocietyAction(data: {
  name: string;
  area: string;
  has_mou?: boolean;
  pre_approved?: boolean;
  contact_person?: string;
  contact_phone?: string;
  contact_role?: string;
  notes?: string;
}): Promise<{ success: boolean; society?: AdminSocietyView; error?: string }> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, error: auth.error || "Unauthorized" };
    }

    if (!data.name?.trim()) {
      return { success: false, error: "Society name is required." };
    }

    const supabase = getAdminSupabaseClient();

    const { data: created, error } = await (supabase.from("society") as any)
      .insert({
        name: data.name.trim(),
        area: data.area?.trim() || "NIBM Road",
        has_mou: Boolean(data.has_mou),
        pre_approved: Boolean(data.pre_approved),
      })
      .select("*")
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, society: created as AdminSocietyView };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function toggleSocietyStatusAction(
  societyId: string,
  field: "has_mou" | "pre_approved",
  value: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) {
      return { success: false, error: "Unauthorized" };
    }

    const supabase = getAdminSupabaseClient();

    const { error } = await (supabase.from("society") as any)
      .update({ [field]: value })
      .eq("id", societyId);

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}
