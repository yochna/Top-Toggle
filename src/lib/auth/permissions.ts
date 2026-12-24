/** Mirrors public.permissions (20261228000200_mk_security and the 20261231 migrations). */
export const PERMISSIONS = [
  "bookings.view_all",
  "bookings.manage",
  "bookings.assign",
  "notes.manage",
  "customers.view",
  "pros.view",
  "pros.approve",
  "services.manage",
  "pricing.manage",
  "areas.manage",
  "payments.view",
  "payments.record",
  "payments.refund",
  "visit_fees.manage",
  "support.chat",
  "complaints.view",
  "complaints.manage",
  "reports.view",
  "audit.view",
  "settings.manage",
  "staff.manage",
  "societies.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export type Portal = "admin" | "society" | "pro" | "customer";

export const PORTAL_HOME: Record<Portal, string> = { admin: "/admin", society: "/society", pro: "/pro", customer: "/app" };
export const PORTAL_LABEL: Record<Portal, string> = { admin: "Operations console", society: "Society admin", pro: "Pro app", customer: "My bookings" };
