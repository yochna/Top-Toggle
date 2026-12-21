"use server";

import { grantCustomerAccess } from "@/lib/auth/customerAccess";
import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { SITE_CONFIG } from "@/config/site";
import { ServiceType } from "@/types/database";
import { saveJobPhotos } from "@/lib/storage/jobPhotos";
import { rateLimit, getClientKey } from "@/lib/rateLimit";
import { headers } from "next/headers";
import { createJobNotification, ensureActiveOffer, PLATFORM_FEE } from "@/lib/jobs/dispatch";

export interface SubmitLeadState {
  success: boolean;
  message?: string;
  error?: string;
  jobId?: string;
}

export async function submitLeadAction(
  prevState: SubmitLeadState | null,
  formData: FormData
): Promise<SubmitLeadState> {
  try {
    const name = (formData.get("name") as string)?.trim();
    let phone = (formData.get("phone") as string)?.trim().replace(/[^0-9]/g, "");
    const flatNo = (formData.get("flat_no") as string)?.trim();
    const societyName = (formData.get("society_name") as string)?.trim();
    const societyId = (formData.get("society_id") as string)?.trim();
    const service = (formData.get("service") as string)?.trim() as ServiceType;
    const description = (formData.get("description") as string)?.trim();
    const isEmergency = formData.get("is_emergency") === "true" || formData.get("is_emergency") === "on";
    const dpdpConsent = formData.get("dpdp_consent") === "true" || formData.get("dpdp_consent") === "on";
    const photoCount = Math.min(5, Math.max(0, parseInt((formData.get("photo_count") as string) || "0", 10) || 0));
    const photoNames = (formData.get("photo_names") as string)?.trim();

    const ip = headers().get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rl = await rateLimit(getClientKey("lead", ip, phone), 5, 10 * 60 * 1000);
    // Second, IP-only limit: varying the phone number must not bypass throttling.
    const rlIp = await rateLimit(getClientKey("lead_ip", ip), 20, 60 * 60 * 1000);
    if (!rl.ok || !rlIp.ok) {
      return {
        success: false,
        error: `Too many requests. Please try again in ${Math.max(rl.retryAfterSec, rlIp.retryAfterSec)} seconds or try again shortly.`,
      };
    }

    if (!dpdpConsent) {
      return { success: false, error: "Consent under the DPDP Act 2023 is required before submitting your service request." };
    }
    if (!name || name.length < 2) return { success: false, error: "Please enter your full name (minimum 2 characters)." };

    if (phone.length === 12 && phone.startsWith("91")) phone = phone.substring(2);
    else if (phone.length === 11 && phone.startsWith("0")) phone = phone.substring(1);
    if (!/^[6-9]\d{9}$/.test(phone)) {
      return { success: false, error: "Please enter a valid 10-digit Indian mobile number (starting with 6, 7, 8, or 9)." };
    }
    if (service !== "plumbing" && service !== "electrical") {
      return { success: false, error: "Please select a valid service category (Plumbing or Electrical)." };
    }
    if (!description || description.length < 5) {
      return { success: false, error: "Please provide a brief description of the issue (minimum 5 characters)." };
    }

    let supabase;
    try {
      supabase = getAdminSupabaseClient();
    } catch (err: any) {
      const allowDemo = process.env.ALLOW_DEMO_LEADS === "true" || (process.env.NODE_ENV !== "production" && process.env.ALLOW_DEMO_LOGIN === "true");
      console.error("Supabase not configured for booking save:", err?.message);
      if (allowDemo) {
        return {
          success: true,
          message: `Request received for ${name} (+91 ${phone})! (Demo mode - Supabase not connected, so this was not saved.)`,
          jobId: "demo-job-101",
        };
      }
      return {
        success: false,
        error: "Couldn't save your request right now. Please try again in a moment or try again shortly.",
      };
    }

    let finalSocietyId: string | null = societyId || null;
    if (!finalSocietyId && societyName) {
      try {
        const { data: matchedSociety } = await (supabase.from("society").select("id").ilike("name", societyName).maybeSingle() as any);
        if (matchedSociety && (matchedSociety as any).id) finalSocietyId = (matchedSociety as any).id;
      } catch {}
    }

    let customerId: string | null = null;
    const { data: existingCustomer, error: findError } = await (supabase.from("customer") as any).select("id").eq("phone", phone).maybeSingle();
    if (findError && (findError.message?.toLowerCase().includes("fetch failed") || findError.message?.toLowerCase().includes("network"))) {
      return { success: false, error: "Couldn't save your request right now. Please check your connection and try again, or try again shortly." };
    }

    if (existingCustomer?.id) {
      customerId = existingCustomer.id;
      await (supabase.from("customer") as any).update({ name, flat_no: flatNo || null, society_id: finalSocietyId }).eq("id", customerId);
    } else {
      const generatedCustomerId = crypto.randomUUID();
      const { data: newCustomer, error: insertError } = await (supabase.from("customer") as any)
        .insert({ id: generatedCustomerId, phone, name, flat_no: flatNo || null, society_id: finalSocietyId })
        .select("id")
        .maybeSingle();
      if (newCustomer?.id) customerId = newCustomer.id;
      else if (!insertError) customerId = generatedCustomerId;
      else {
        const msg = (insertError?.message || findError?.message || "").toLowerCase();
        const friendly = msg.includes("fetch failed") || msg.includes("network") || msg.includes("failed to fetch")
          ? "Couldn't save your request right now. Please try again in a moment or try again shortly."
          : "Couldn't save your contact details right now. Please try again or try again shortly.";
        return { success: false, error: friendly };
      }
    }

    if (customerId) {
      const { error: consentError } = await (supabase.from("consent_record") as any).insert({
        customer_id: customerId,
        purpose: "service_request_contact",
        text_version: SITE_CONFIG.dpdpConsent.version,
      });
      if (consentError) console.warn("Notice: Consent record creation warning (non-fatal):", consentError.message);
    }

    const generatedJobId = crypto.randomUUID();
    let finalDescription = `[${societyName || "Apartment"} - ${flatNo || "Unit"}] ${description}`;
    if (photoCount > 0) finalDescription += ` [${photoCount} photo(s) attached${photoNames ? `: ${photoNames}` : ""}]`;

    const jobPayload: any = { id: generatedJobId, customer_id: customerId, service, description: finalDescription, status: "New", is_emergency: isEmergency };
    let { data: job, error: jobError } = await (supabase.from("job") as any).insert(jobPayload).select("id").maybeSingle();
    if (jobError && (jobError.message?.includes("is_emergency") || jobError.code === "42703")) {
      const { is_emergency: _unused, ...fallbackPayload } = jobPayload;
      const retryResult = await (supabase.from("job") as any).insert(fallbackPayload).select("id").maybeSingle();
      job = retryResult.data; jobError = retryResult.error;
    }

    const createdJobId = (job as any)?.id || (!jobError ? generatedJobId : null);
    if (jobError && !createdJobId) {
      const msg = (jobError?.message || "").toLowerCase();
      const friendly = msg.includes("fetch failed") || msg.includes("network") || msg.includes("failed to fetch")
        ? "Couldn't save your request right now. Please try again in a moment or try again shortly."
        : "Couldn't save your service request right now. Please try again or try again shortly.";
      return { success: false, error: friendly };
    }

    if (createdJobId && photoCount > 0) {
      const photosToSave: { dataUrl: string; name?: string; size?: number; uploadedBy: "customer" }[] = [];
      for (let i = 0; i < photoCount; i++) {
        const dataUrl = formData.get(`photo_data_${i}`) as string;
        const pName = formData.get(`photo_name_${i}`) as string;
        const pSize = parseInt((formData.get(`photo_size_${i}`) as string) || "0", 10);
        if (dataUrl && /^data:image\/(jpeg|png|webp|gif|heic|heif);base64,/i.test(dataUrl) && dataUrl.length <= 7_500_000) {
          photosToSave.push({ dataUrl, name: pName || `photo_${i + 1}.jpg`, size: pSize || undefined, uploadedBy: "customer" });
        }
      }
      if (photosToSave.length > 0) {
        try { await saveJobPhotos(createdJobId, photosToSave); } catch (photoSaveErr: any) { console.warn("Notice: Non-blocking photo save error:", photoSaveErr?.message); }
      }
    }

    // The browser that just booked may view/act on this job without re-verifying.
    try { await grantCustomerAccess(createdJobId); } catch (accessErr: any) { console.warn("Notice: could not set customer access cookie:", accessErr?.message); }

    // Customer confirmation: in-app first, SMS only when Twilio is configured.
    const shortId = String(createdJobId).slice(0, 8);
    const trackUrl = `${(process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://top-toggle.vercel.app").replace(/\/+$/, "")}/track/${createdJobId}`;
    const requestNotice = `Your ${service} request #${shortId} has been made. Please wait for the technician to accept it. We offer it to the highest-rated available technician first, for 5 minutes each, and you'll be notified as soon as one accepts.`;

    if (customerId) {
      await createJobNotification(supabase, {
        jobId: createdJobId,
        recipientRole: "customer",
        recipientId: customerId,
        title: "Request received — finding your technician",
        body: requestNotice,
        href: `/track/${createdJobId}`,
        smsPhone: phone,
        smsBody: `Hi ${name}, ${requestNotice} Track: ${trackUrl}`,
      });
    }

    // Offer immediately to the top-rated active technician (5-minute window).
    try {
      await ensureActiveOffer(supabase, createdJobId);
    } catch (offerError: any) {
      console.warn("Notice: initial offer warning:", offerError?.message || offerError);
    }

    return {
      success: true,
      message: `Thank you, ${name}! Your request has been made. We're offering it to our highest-rated available technicians; you'll be notified the moment one accepts. A non-refundable ₹${PLATFORM_FEE} platform fee applies after acceptance.`,
      jobId: createdJobId,
    };
  } catch (error: any) {
    const msg = String(error?.message || "").toLowerCase();
    const cause = String(error?.cause?.message || error?.cause || "").toLowerCase();
    console.error("Unexpected error in submitLeadAction:", { message: error?.message, cause: error?.cause });
    const isNetwork =
      msg.includes("fetch failed") ||
      msg.includes("network") ||
      msg.includes("failed to fetch") ||
      msg.includes("econn") ||
      msg.includes("enotfound") ||
      msg.includes("etimedout") ||
      cause.includes("fetch failed") ||
      cause.includes("econn") ||
      cause.includes("enotfound") ||
      cause.includes("etimedout");
    return {
      success: false,
      error: isNetwork
        ? "Couldn't save your request right now. Please check your connection and try again, or try again shortly."
        : "Couldn't save your request right now. Please try again or try again shortly.",
    };
  }
}
