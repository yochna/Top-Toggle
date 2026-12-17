"use server";

import { getAdminSupabaseClient } from "@/lib/supabase/server";

export interface SocietyPartnerLeadState {
  success: boolean;
  message?: string;
  error?: string;
}

export async function submitSocietyPartnerAction(
  prevState: SocietyPartnerLeadState | null,
  formData: FormData
): Promise<SocietyPartnerLeadState> {
  try {
    const societyName = (formData.get("society_name") as string)?.trim();
    const locality = ((formData.get("locality") as string) || (formData.get("area") as string) || "NIBM Road").trim();
    const contactName = (formData.get("contact_name") as string)?.trim();
    const contactRole = (formData.get("contact_role") as string)?.trim() || "Managing Committee Member";
    const phone = (formData.get("phone") as string)?.trim().replace(/[^0-9]/g, "");
    const interest = (formData.get("interest") as string)?.trim();

    if (!societyName || !contactName || !phone) {
      return {
        success: false,
        error: "Please provide Society Name, Contact Person Name, and Mobile Number.",
      };
    }

    let supabase;
    try {
      supabase = getAdminSupabaseClient();
    } catch {
      return {
        success: false,
        error: "Couldn't save your society nomination right now. Please try again shortly.",
      };
    }

    const { data: existing, error: findError } = await supabase
      .from("society")
      .select("id")
      .ilike("name", `%${societyName}%`)
      .maybeSingle();

    if (findError) {
      return {
        success: false,
        error: "Couldn't save your society nomination right now. Please try again shortly.",
      };
    }

    if (existing) {
      const { error: updateError } = await (supabase.from("society") as any)
        .update({ area: locality })
        .eq("id", (existing as any).id);
      if (updateError) {
        return {
          success: false,
          error: "Couldn't save your society nomination right now. Please try again shortly.",
        };
      }
    } else {
      const { error: insertError } = await (supabase.from("society") as any).insert({
        name: societyName,
        area: locality,
        has_mou: false,
        pre_approved: false,
      });
      if (insertError) {
        return {
          success: false,
          error: "Couldn't save your society nomination right now. Please try again shortly.",
        };
      }
    }

    return {
      success: true,
      message: `Thank you, ${contactName}! We have recorded the partnership inquiry for ${societyName}. Our operations team will contact you shortly.`,
    };
  } catch {
    return {
      success: false,
      error: "Couldn't save your society nomination right now. Please try again shortly.",
    };
  }
}
