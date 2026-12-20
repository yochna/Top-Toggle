import crypto from "crypto";
import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { sendSms } from "@/lib/sms";
import { sendWhatsAppTemplate, isWhatsAppConfigured } from "@/lib/whatsapp";
import { WaTemplateName } from "@/lib/whatsappTemplates";
import { JobStatus } from "@/types/database";
import { autoStatusFromDetails, getStepIndex, isCancelled } from "@/lib/jobs/workflow";
import {
  OFFER_WINDOW_MINUTES,
  OFFER_WINDOW_MS,
  PLATFORM_FEE,
  PLATFORM_FEE_SHARE,
  PRO_FEE_SHARE,
} from "@/lib/jobs/fees";

export {
  OFFER_WINDOW_MINUTES,
  OFFER_WINDOW_MS,
  PLATFORM_FEE,
  PLATFORM_FEE_SHARE,
  PRO_FEE_SHARE,
} from "@/lib/jobs/fees";

export type AdminSupabase = ReturnType<typeof getAdminSupabaseClient>;

export const CLAIMABLE_STATUSES: JobStatus[] = [
  "New",
  "Contacted",
  "Estimated",
  "Approved",
  "Scheduled",
  "Rescheduled",
];

export interface DispatchResult {
  ok: boolean;
  error?: string;
  setupNeeded?: boolean;
  offeredProId?: string;
}

interface NotificationParams {
  jobId: string;
  recipientRole: "customer" | "pro";
  recipientId: string;
  title: string;
  body: string;
  href?: string;
  smsPhone?: string | null;
  smsBody?: string;
  /** If set and WhatsApp is configured, sent as a WhatsApp template first; SMS is the fallback. */
  whatsapp?: { template: WaTemplateName; params: Array<string | number | null | undefined> };
}

function getAppUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://top-toggle.vercel.app").replace(/\/+$/, "");
}

function isMissingTable(error: any): boolean {
  const code = String(error?.code || "");
  const message = String(error?.message || "").toLowerCase();
  return code === "42P01" || message.includes("does not exist") || message.includes("relation");
}

function shortId(jobId: string): string {
  return String(jobId).slice(0, 8);
}

/** Deterministic 4-digit completion PIN, shared with the customer only after work is done. */
export function getCompletionPin(jobId: string): string {
  const secret =
    process.env.ADMIN_SESSION_SECRET ||
    process.env.PRO_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    (process.env.NODE_ENV === "production" ? "" : "tap-toggle-local-dev-only");
  if (!secret) throw new Error("Session secret is not configured.");
  const digest = crypto.createHmac("sha256", secret).update(`completion-pin:${jobId}`).digest("hex");
  // Convert to a stable 4-digit PIN so technicians only need a numeric field.
  return String(parseInt(digest.slice(-8), 16) % 10000).padStart(4, "0");
}

/** Writes an in-app message and sends the same text by SMS only when Twilio is configured. */
export async function createJobNotification(
  supabase: AdminSupabase,
  params: NotificationParams
): Promise<boolean> {
  try {
    const { error } = await (supabase.from("job_notification") as any).insert({
      job_id: params.jobId,
      recipient_role: params.recipientRole,
      recipient_id: params.recipientId,
      title: params.title,
      body: params.body,
      href: params.href || null,
    });

    if (error) {
      if (!isMissingTable(error)) console.warn("Notification save warning:", error.message);
      return false;
    }

    if (params.smsPhone) {
      try {
        let delivered = false;
        if (params.whatsapp && isWhatsAppConfigured()) {
          const wa = await sendWhatsAppTemplate({
            toPhone: params.smsPhone,
            template: params.whatsapp.template,
            params: params.whatsapp.params,
          });
          delivered = wa.ok;
          if (!wa.ok) console.warn("WhatsApp send failed, falling back to SMS:", wa.error);
        }
        if (!delivered) {
          await sendSms({ toPhone: params.smsPhone, body: (params.smsBody || params.body).slice(0, 1600) });
        }
      } catch {
        // WhatsApp/SMS are optional; the in-app message is already stored.
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function getJobContacts(supabase: AdminSupabase, jobId: string, proId?: string | null) {
  const { data: job } = await (supabase.from("job") as any)
    .select(`
      id,
      service,
      status,
      customer_id,
      customer:customer_id (name, phone, flat_no, society:society_id (name))
    `)
    .eq("id", jobId)
    .maybeSingle();

  const customer: any = (job as any)?.customer || {};
  let pro: any = null;
  if (proId) {
    const { data } = await (supabase.from("pro") as any)
      .select("id, name, phone, service, health_score")
      .eq("id", proId)
      .maybeSingle();
    pro = data;
  }

  return {
    job: job as any,
    customer,
    pro,
    societyName: customer?.society?.name || "your society",
  };
}

/** Records the ₹50 booking fee (internal split 30/20, never shown to customers) once a pro accepts. */
export async function recordPlatformFee(
  supabase: AdminSupabase,
  jobId: string,
  proId: string
): Promise<void> {
  try {
    await (supabase.from("platform_fee") as any).upsert(
      {
        job_id: jobId,
        pro_id: proId,
        amount: PLATFORM_FEE,
        pro_amount: PRO_FEE_SHARE,
        platform_amount: PLATFORM_FEE_SHARE,
        status: "recorded",
      },
      { onConflict: "job_id", ignoreDuplicates: true }
    );
  } catch (error: any) {
    if (!isMissingTable(error)) console.warn("Platform fee save warning:", error?.message);
  }
}

/** Customer message when work reaches Done; the actual PIN is revealed on their tracker. */
export async function notifyCustomerJobDone(
  supabase: AdminSupabase,
  jobId: string
): Promise<void> {
  try {
    const { data: jobData, error } = await (supabase.from("job") as any)
      .select(`
        id,
        service,
        customer_id,
        customer:customer_id (name, phone),
        pro:pro_id (name)
      `)
      .eq("id", jobId)
      .maybeSingle();

    if (error || !jobData) return;
    const job = jobData as any;
    const customer: any = job.customer || {};
    const proName = job.pro?.name || "Your technician";

    await createJobNotification(supabase, {
      jobId,
      recipientRole: "customer",
      recipientId: job.customer_id,
      title: "Work done — share your completion PIN",
      body: `${proName} has marked your ${job.service} visit as done. Open your tracking page to see the 4-digit completion PIN and share it with them to confirm the work before final payment. Track: ${getAppUrl()}/track/${jobId}`,
      href: `/track/${jobId}`,
      smsPhone: customer.phone,
      smsBody: `Tap & Toggle: ${proName} marked job #${shortId(jobId)} as done. Open ${getAppUrl()}/track/${jobId} for your completion PIN before final payment.`,
      whatsapp: { template: "tt_work_done", params: [proName, job.service, `${getAppUrl()}/track/${jobId}`] },
    });
  } catch {
    // Notifications are best-effort and never block a status update.
  }
}

/** Asks the customer to rate the technician once the job is paid. Best-effort; never blocks payment. */
export async function notifyCustomerReviewRequest(supabase: AdminSupabase, jobId: string): Promise<void> {
  try {
    const { data: jobData } = await (supabase.from("job") as any)
      .select("id, service, customer_id, customer:customer_id (phone), pro:pro_id (name)")
      .eq("id", jobId)
      .maybeSingle();
    const job = jobData as any;
    if (!job || !job.pro?.name) return;

    // One request per job.
    const { data: existing } = await (supabase.from("job_notification") as any)
      .select("id")
      .eq("job_id", jobId)
      .eq("recipient_role", "customer")
      .eq("title", "How was your visit?")
      .limit(1);
    if (existing && (existing as any[]).length > 0) return;

    const link = `${getAppUrl()}/track/${jobId}`;
    await createJobNotification(supabase, {
      jobId,
      recipientRole: "customer",
      recipientId: job.customer_id,
      title: "How was your visit?",
      body: `Thanks for choosing Tap & Toggle! Please rate your visit with ${job.pro.name}: ${link}`,
      href: `/track/${jobId}`,
      smsPhone: job.customer?.phone,
      smsBody: `Tap & Toggle: how was your visit with ${job.pro.name}? Rate it in 10 seconds: ${link}`,
      whatsapp: { template: "tt_rate_visit", params: [job.pro.name, link] },
    });
  } catch {
    // best effort
  }
}

async function expireStaleOffers(supabase: AdminSupabase, jobId: string, nowIso: string): Promise<void> {
  const { data: stale, error } = await (supabase.from("job_offer") as any)
    .select("id, pro_id")
    .eq("job_id", jobId)
    .eq("status", "pending")
    .lt("expires_at", nowIso);

  if (error) return;

  for (const offer of (stale || []) as any[]) {
    const { error: updateError } = await (supabase.from("job_offer") as any)
      .update({ status: "expired", responded_at: nowIso })
      .eq("id", offer.id)
      .eq("status", "pending");
    if (updateError) continue;

    await createJobNotification(supabase, {
      jobId,
      recipientRole: "pro",
      recipientId: offer.pro_id,
      title: "Request window ended",
      body: "The 5-minute acceptance window ended. The request has moved to the next technician.",
      href: "/pro",
    });
  }
}

/**
 * Ensures an unassigned job is offered to the highest-rated available technician.
 * A technician gets 5 minutes; expired/declined offers move down the rating list.
 */
export async function ensureActiveOffer(
  supabase: AdminSupabase,
  jobId: string
): Promise<DispatchResult> {
  try {
    const { data: jobData, error: jobError } = await (supabase.from("job") as any)
      .select(`
        id,
        service,
        status,
        pro_id,
        customer_id,
        customer:customer_id (name, phone, flat_no, society:society_id (name))
      `)
      .eq("id", jobId)
      .maybeSingle();

    if (jobError) return { ok: false, error: "Could not check dispatch status." };
    if (!jobData) return { ok: false, error: "This request no longer exists." };

    const job = jobData as any;
    if (job.pro_id || isCancelled(job.status as JobStatus) || getStepIndex(job.status as JobStatus) >= 4) {
      return { ok: true };
    }
    if (!CLAIMABLE_STATUSES.includes(job.status as JobStatus)) return { ok: true };

    const nowIso = new Date().toISOString();
    await expireStaleOffers(supabase, jobId, nowIso);

    const { data: active, error: activeError } = await (supabase.from("job_offer") as any)
      .select("id, pro_id, expires_at")
      .eq("job_id", jobId)
      .eq("status", "pending")
      .gte("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (activeError) {
      if (isMissingTable(activeError)) return { ok: false, setupNeeded: true };
      return { ok: false, error: "Could not check the technician queue." };
    }
    if (active) return { ok: true, offeredProId: (active as any).pro_id };

    const { data: prior, error: priorError } = await (supabase.from("job_offer") as any)
      .select("pro_id")
      .eq("job_id", jobId);
    if (priorError) return { ok: false, error: "Could not read previous offers." };

    const tried = new Set(((prior || []) as any[]).map((row) => row.pro_id));

    let prosResult = await (supabase.from("pro") as any)
      .select("id, name, phone, service, active, health_score, accepting_requests, active_job_count, created_at")
      .eq("service", job.service)
      .eq("active", true)
      .eq("accepting_requests", true)
      .order("health_score", { ascending: false })
      .order("active_job_count", { ascending: true })
      .order("created_at", { ascending: true });

    if (prosResult.error?.code === "42703") {
      prosResult = await (supabase.from("pro") as any)
        .select("id, name, phone, service, active, health_score, active_job_count, created_at")
        .eq("service", job.service)
        .eq("active", true)
        .order("health_score", { ascending: false })
        .order("created_at", { ascending: true });
    }

    if (prosResult.error) return { ok: false, error: "Could not load the technician queue." };

    const candidate = ((prosResult.data || []) as any[]).find((p) => !tried.has(p.id));
    if (!candidate) return { ok: true };

    const expiresAt = new Date(Date.now() + OFFER_WINDOW_MS).toISOString();
    const { data: inserted, error: insertError } = await (supabase.from("job_offer") as any)
      .insert({
        job_id: jobId,
        pro_id: candidate.id,
        status: "pending",
        expires_at: expiresAt,
      })
      .select("id, pro_id")
      .maybeSingle();

    if (insertError) {
      if (insertError.code === "23505") return { ok: true };
      return { ok: false, error: "Could not offer this request to a technician." };
    }

    if (job.status === "New") {
      await (supabase.from("job") as any)
        .update({ status: "Contacted" })
        .eq("id", jobId)
        .eq("status", "New");
    }

    const customer: any = job.customer || {};
    const societyName = customer?.society?.name || "your society";
    await createJobNotification(supabase, {
      jobId,
      recipientRole: "pro",
      recipientId: candidate.id,
      title: "New request for you — accept within 5 minutes",
      body: `${job.service} request #${shortId(jobId)} at ${societyName}${customer?.flat_no ? `, flat ${customer.flat_no}` : ""}. Customer contact details unlock after you accept.`,
      href: `/pro/jobs/${jobId}`,
      smsPhone: candidate.phone,
      smsBody: `Tap & Toggle: new ${job.service} request #${shortId(jobId)} is offered to you. Open ${getAppUrl()}/pro and accept within ${OFFER_WINDOW_MINUTES} minutes.`,
      whatsapp: { template: "tt_job_offer", params: [job.service, societyName, `${getAppUrl()}/pro/jobs/${jobId}`] },
    });

    return { ok: true, offeredProId: (inserted as any)?.pro_id || candidate.id };
  } catch (error: any) {
    console.error("ensureActiveOffer failed:", error?.message || error);
    return { ok: false, error: "Could not update the technician queue right now." };
  }
}

/** Accepts the current 5-minute offer and locks the job to that technician. */
export async function acceptOfferForPro(
  supabase: AdminSupabase,
  jobId: string,
  proId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const nowIso = new Date().toISOString();
    const { data: offer, error: offerError } = await (supabase.from("job_offer") as any)
      .select("id, pro_id, status, expires_at")
      .eq("job_id", jobId)
      .eq("pro_id", proId)
      .eq("status", "pending")
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (offerError) {
      if (isMissingTable(offerError)) {
        return { success: false, error: "Dispatch queue is not set up yet. Please refresh after the database migration." };
      }
      return { success: false, error: "Could not verify this request right now." };
    }
    if (!offer) {
      return { success: false, error: "This request is no longer available. Its 5-minute window may have ended." };
    }

    const { data: accepted, error: acceptError } = await (supabase.from("job_offer") as any)
      .update({ status: "accepted", responded_at: nowIso })
      .eq("id", (offer as any).id)
      .eq("status", "pending")
      .gt("expires_at", nowIso)
      .select("id")
      .maybeSingle();

    if (acceptError || !accepted) {
      return { success: false, error: "This request was already accepted or its time ended." };
    }

    const { data: jobData, error: jobError } = await (supabase.from("job") as any)
      .select("id, status, service")
      .eq("id", jobId)
      .maybeSingle();
    if (jobError || !jobData) return { success: false, error: "This request no longer exists." };

    const nextStatus = autoStatusFromDetails((jobData as any).status as JobStatus, { proId });
    const { data: claimed, error: claimError } = await (supabase.from("job") as any)
      .update({ pro_id: proId, status: nextStatus })
      .eq("id", jobId)
      .is("pro_id", null)
      .select("id")
      .maybeSingle();

    if (claimError || !claimed) {
      await (supabase.from("job_offer") as any)
        .update({ status: "declined", responded_at: nowIso })
        .eq("id", (offer as any).id);
      return { success: false, error: "This request was already assigned to another technician." };
    }

    await (supabase.from("job_offer") as any)
      .update({ status: "expired", responded_at: nowIso })
      .eq("job_id", jobId)
      .eq("status", "pending")
      .neq("id", (offer as any).id);

    await recordPlatformFee(supabase, jobId, proId);

    const { job, customer, pro, societyName } = await getJobContacts(supabase, jobId, proId);
    const proName = pro?.name || "A technician";
    const customerName = customer?.name || "Resident";

    await createJobNotification(supabase, {
      jobId,
      recipientRole: "customer",
      recipientId: job.customer_id,
      title: "Technician accepted your request",
      body: `${proName} accepted your ${job.service} request #${shortId(jobId)}. Please pay the non-refundable ₹${PLATFORM_FEE} booking fee on your tracking page to confirm the visit. Your completion PIN will appear there once the work is done. Track here: ${getAppUrl()}/track/${jobId}`,
      href: `/track/${jobId}`,
      smsPhone: customer?.phone,
      smsBody: `Tap & Toggle: ${proName} accepted your ${job.service} request #${shortId(jobId)} at ${societyName}. Pay the ₹${PLATFORM_FEE} booking fee here to confirm the visit: ${getAppUrl()}/track/${jobId}`,
      whatsapp: { template: "tt_job_accepted_customer", params: [proName, job.service, `${getAppUrl()}/track/${jobId}`] },
    });

    await createJobNotification(supabase, {
      jobId,
      recipientRole: "pro",
      recipientId: proId,
      title: "Request accepted — customer details unlocked",
      body: `${customerName} at ${societyName}${customer?.flat_no ? `, flat ${customer.flat_no}` : ""} is waiting for your visit. You can start once the customer has paid the booking fee.`,
      href: `/pro/jobs/${jobId}`,
      smsPhone: pro?.phone,
      smsBody: `Tap & Toggle: you accepted job #${shortId(jobId)}. Customer details are now unlocked in the pro portal.`,
      whatsapp: { template: "tt_job_accepted_pro", params: [job.service, societyName, `${getAppUrl()}/pro/jobs/${jobId}`] },
    });

    return { success: true };
  } catch (error: any) {
    console.error("acceptOfferForPro failed:", error?.message || error);
    return { success: false, error: "Couldn't accept this request right now. Please try again." };
  }
}

/** Declines the current offer and immediately passes the request to the next rated pro. */
export async function declineOfferForPro(
  supabase: AdminSupabase,
  jobId: string,
  proId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const nowIso = new Date().toISOString();
    const { data: offer, error: offerError } = await (supabase.from("job_offer") as any)
      .select("id")
      .eq("job_id", jobId)
      .eq("pro_id", proId)
      .eq("status", "pending")
      .gt("expires_at", nowIso)
      .maybeSingle();

    if (offerError || !offer) {
      return { success: false, error: "This request is no longer waiting for you." };
    }

    await (supabase.from("job_offer") as any)
      .update({ status: "declined", responded_at: nowIso })
      .eq("id", (offer as any).id)
      .eq("status", "pending");

    await ensureActiveOffer(supabase, jobId);
    return { success: true };
  } catch {
    return { success: false, error: "Couldn't decline this request right now." };
  }
}
