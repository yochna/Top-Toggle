/**
 * WhatsApp message templates used by Tap & Toggle (Level 2: WhatsApp Cloud API).
 *
 * Messages the business starts must use templates approved by Meta, with the
 * exact body below. Submit each one in WhatsApp Manager → Message templates
 * (category "Utility", language English), using the same name and wording.
 * See WHATSAPP_SETUP.md. This file has no secrets and is safe to unit test.
 */

export type WaTemplateName =
  | "tt_job_offer"
  | "tt_job_accepted_customer"
  | "tt_job_accepted_pro"
  | "tt_work_done"
  | "tt_rate_visit"
  | "tt_pin_code";

export interface WaTemplateDef {
  name: WaTemplateName;
  category: "UTILITY" | "AUTHENTICATION";
  /** Body text exactly as it must be submitted to Meta. {{n}} are the variables. */
  body: string;
  paramCount: number;
  /** Authentication templates carry a one-tap "copy code" button that repeats the code. */
  codeButton?: boolean;
}

export const WA_TEMPLATES: Record<WaTemplateName, WaTemplateDef> = {
  tt_job_offer: {
    name: "tt_job_offer",
    category: "UTILITY",
    body: "New {{1}} request at {{2}}. Open the Tap & Toggle app within 5 minutes to accept it: {{3}}",
    paramCount: 3,
  },
  tt_job_accepted_customer: {
    name: "tt_job_accepted_customer",
    category: "UTILITY",
    body: "{{1}} accepted your {{2}} request. Please pay the booking fee on your tracking page to confirm the visit: {{3}}",
    paramCount: 3,
  },
  tt_job_accepted_pro: {
    name: "tt_job_accepted_pro",
    category: "UTILITY",
    body: "You are booked for a {{1}} visit at {{2}}. You can start once the customer has paid the booking fee. Details: {{3}}",
    paramCount: 3,
  },
  tt_work_done: {
    name: "tt_work_done",
    category: "UTILITY",
    body: "{{1}} has marked your {{2}} visit as done. Open your tracking page to see the completion PIN: {{3}}",
    paramCount: 3,
  },
  tt_rate_visit: {
    name: "tt_rate_visit",
    category: "UTILITY",
    body: "How was your visit with {{1}}? Rate it in 10 seconds: {{2}}",
    paramCount: 2,
  },
  tt_pin_code: {
    name: "tt_pin_code",
    category: "AUTHENTICATION",
    body: "{{1}} is your Tap & Toggle verification code.",
    paramCount: 1,
    codeButton: true,
  },
};

/**
 * WhatsApp rejects template variables containing newlines, tabs or 4+ spaces,
 * and empty values. Collapse whitespace and cap the length.
 */
export function sanitizeTemplateParam(value: string | number | null | undefined, fallback = "-"): string {
  const text = String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, 200);
  return text || fallback;
}
