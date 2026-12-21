/** Mirrors public.permissions. Keep in sync with migration 20261223000300. */
export const PERMISSIONS = [
  "society.manage",
  "structure.manage",
  "residents.view",
  "residents.manage",
  "technicians.view",
  "technicians.manage",
  "vendors.manage",
  "services.manage",
  "pricing.manage",
  "bookings.create",
  "bookings.create_for_others",
  "bookings.view_all",
  "bookings.manage",
  "bookings.assign",
  "notes.manage",
  "complaints.view",
  "complaints.manage",
  "payments.view",
  "payments.record",
  "payments.refund",
  "reports.view",
  "roles.manage",
  "audit.view",
  "jobs.work",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export type Portal = "admin" | "technician" | "resident";

/** Any of these unlocks the society admin / helpdesk console. */
export const ADMIN_CONSOLE_PERMISSIONS: Permission[] = [
  "bookings.view_all",
  "society.manage",
  "residents.view",
  "technicians.view",
  "reports.view",
];

export const PORTAL_HOME: Record<Portal, string> = {
  admin: "/admin",
  technician: "/technician",
  resident: "/app",
};

export const PORTAL_LABEL: Record<Portal, string> = {
  admin: "Society console",
  technician: "Technician app",
  resident: "Resident app",
};

export function portalsFor(permissions: readonly string[]): Portal[] {
  const out: Portal[] = [];
  if (ADMIN_CONSOLE_PERMISSIONS.some((p) => permissions.includes(p))) out.push("admin");
  if (permissions.includes("jobs.work")) out.push("technician");
  if (permissions.includes("bookings.create")) out.push("resident");
  return out;
}
