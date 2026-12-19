"use server";

import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { hasCustomerAccess } from "@/lib/auth/customerAccess";
import { rateLimit, getClientKey, getClientIp } from "@/lib/rateLimit";
import { isUuid } from "@/lib/security/helpers";
import { getStepIndex, isCancelled } from "@/lib/jobs/workflow";
import { averageRating, cleanReviewComment, cleanReviewTags, computeHealthScore } from "@/lib/reviews";
import { JobStatus } from "@/types/database";

export interface JobReviewState {
  eligible: boolean;
  proName?: string;
  review?: { rating: number; tags: string[]; comment: string | null } | null;
}

/** Whether this job can be reviewed (technician finished the work) and whether it already was. */
export async function fetchJobReviewAction(
  jobId: string
): Promise<{ success: boolean; state?: JobReviewState }> {
  try {
    if (!isUuid(jobId) || !(await hasCustomerAccess(jobId))) return { success: false };
    const supabase = getAdminSupabaseClient();
    const { data: job } = await (supabase.from("job") as any)
      .select("status, pro_id, pro:pro_id ( name )")
      .eq("id", jobId)
      .maybeSingle();
    const j = job as any;
    if (!j || !j.pro_id) return { success: true, state: { eligible: false } };
    const status = j.status as JobStatus;
    const eligible = !isCancelled(status) && getStepIndex(status) >= getStepIndex("Done");

    const { data: review, error } = await (supabase.from("job_review") as any)
      .select("rating, tags, comment")
      .eq("job_id", jobId)
      .maybeSingle();
    // Table missing (migration not run yet): quietly disable reviews.
    if (error) return { success: true, state: { eligible: false } };

    return {
      success: true,
      state: {
        eligible,
        proName: j.pro?.name || "your technician",
        review: review ? { rating: (review as any).rating, tags: (review as any).tags || [], comment: (review as any).comment ?? null } : null,
      },
    };
  } catch {
    return { success: false };
  }
}

export async function submitJobReviewAction(
  jobId: string,
  rating: number,
  tags: string[],
  comment: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!isUuid(jobId) || !(await hasCustomerAccess(jobId))) {
      return { success: false, error: "Please verify your booking first." };
    }
    const stars = Math.round(Number(rating));
    if (!Number.isFinite(stars) || stars < 1 || stars > 5) {
      return { success: false, error: "Please choose a star rating from 1 to 5." };
    }

    const rl = await rateLimit(getClientKey("review", getClientIp(), jobId), 5, 60 * 60 * 1000);
    if (!rl.ok) return { success: false, error: "Too many attempts. Please try again later." };

    const supabase = getAdminSupabaseClient();
    const { data: job } = await (supabase.from("job") as any)
      .select("status, pro_id")
      .eq("id", jobId)
      .maybeSingle();
    const j = job as any;
    if (!j || !j.pro_id) return { success: false, error: "This job has no technician to review." };
    const status = j.status as JobStatus;
    if (isCancelled(status) || getStepIndex(status) < getStepIndex("Done")) {
      return { success: false, error: "You can review once the work is finished." };
    }

    const { error: insertError } = await (supabase.from("job_review") as any).insert({
      job_id: jobId,
      pro_id: j.pro_id,
      rating: stars,
      tags: cleanReviewTags(tags),
      comment: cleanReviewComment(comment),
    });
    if (insertError) {
      if ((insertError as any).code === "23505") return { success: false, error: "You've already reviewed this visit. Thank you!" };
      return { success: false, error: "Couldn't save your review. Please try again." };
    }

    // Refresh the technician's totals and dispatch score (best effort; the review is already saved).
    try {
      const { data: all } = await (supabase.from("job_review") as any).select("rating").eq("pro_id", j.pro_id);
      const ratings = ((all || []) as any[]).map((r) => Number(r.rating));
      await (supabase.from("pro") as any)
        .update({
          review_count: ratings.length,
          review_avg: averageRating(ratings),
          health_score: computeHealthScore(ratings),
        })
        .eq("id", j.pro_id);
    } catch {
      console.warn("Review saved but technician totals could not be updated.");
    }
    return { success: true };
  } catch {
    return { success: false, error: "Couldn't save your review. Please try again." };
  }
}
