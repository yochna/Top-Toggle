import type { JobStatus } from "@/types/database";

/**
 * ONE set of lifecycle steps, shared by operator, customer and technician views.
 * The database keeps granular statuses; the UI shows these 5 stages only.
 */
export const JOB_STEPS = [
  {
    index: 0,
    key: "requested",
    label: "Request received",
    short: "Requested",
    description: "Ticket logged, searching for a technician",
    representative: "New" as JobStatus,
    statuses: ["New"] as JobStatus[],
  },
  {
    index: 1,
    key: "estimate",
    label: "Estimate & match",
    short: "Matching",
    description: "Highest-rated technician offered the request",
    representative: "Contacted" as JobStatus,
    statuses: ["Contacted", "Estimated", "Approved", "Scheduled", "Rescheduled"] as JobStatus[],
  },
  {
    index: 2,
    key: "assigned",
    label: "Technician assigned",
    short: "Assigned",
    description: "Vetted pro assigned to the job",
    representative: "Assigned" as JobStatus,
    statuses: ["Assigned", "On the way", "Arrived"] as JobStatus[],
  },
  {
    index: 3,
    key: "work",
    label: "Work in progress",
    short: "In progress",
    description: "Repair underway at the flat",
    representative: "In Progress" as JobStatus,
    statuses: ["In Progress", "Partial"] as JobStatus[],
  },
  {
    index: 4,
    key: "done",
    label: "Done & protected",
    short: "Done",
    description: "Repair complete, warranty active",
    representative: "Done" as JobStatus,
    statuses: ["Done", "Paid", "Warranty", "Closed"] as JobStatus[],
  },
] as const;

export const CANCELLED_STATUSES: JobStatus[] = ["Cancelled", "No-show"];

export function isCancelled(status: JobStatus): boolean {
  return CANCELLED_STATUSES.includes(status);
}

export function getStepIndex(status: JobStatus): number {
  if (isCancelled(status)) return -1;
  const found = JOB_STEPS.find((step) => (step.statuses as readonly JobStatus[]).includes(status));
  return found ? found.index : 0;
}

export function getStep(status: JobStatus) {
  if (isCancelled(status)) {
    return {
      index: -1,
      key: "cancelled",
      label: "Cancelled",
      short: "Cancelled",
      description: "Ticket closed without service",
      representative: "Cancelled" as JobStatus,
      statuses: CANCELLED_STATUSES,
    };
  }
  return JOB_STEPS[getStepIndex(status)];
}

export function isFinished(status: JobStatus): boolean {
  return getStepIndex(status) >= 4 || isCancelled(status);
}

/** A job can only be cancelled before work starts. */
export function isCancellable(status: JobStatus): boolean {
  return !isFinished(status) && getStepIndex(status) <= 2;
}

/**
 * Allowed operator transitions: current step, next step only, or cancel before work.
 * This prevents jumps such as New -> Paid and blocks cancellation after completion.
 */
export function allowedAdminStatuses(current: JobStatus): JobStatus[] {
  if (isFinished(current)) return [current];

  const currentIndex = getStepIndex(current);
  const result: JobStatus[] = [current];

  const next = JOB_STEPS[currentIndex + 1];
  if (next) result.push(next.representative);

  if (isCancellable(current)) result.push("Cancelled");
  return Array.from(new Set(result));
}

/** Technician can move within assigned -> in-progress -> done only. */
export function allowedProStatuses(current: JobStatus): JobStatus[] {
  const currentIndex = getStepIndex(current);
  if (isFinished(current) || isCancelled(current)) return [current];
  if (currentIndex < 2) return ["Assigned", "On the way", "In Progress", "Done"];
  if (currentIndex === 2) return ["On the way", "Arrived", "In Progress", "Done"];
  if (currentIndex === 3) return ["In Progress", "Done"];
  return [current];
}

export function isAllowedStatusChange(from: JobStatus, to: JobStatus): boolean {
  if (from === to) return true;
  if (isFinished(from)) return false;

  if (isCancelled(to)) return isCancellable(from);
  if (isFinished(to) && to !== "Done") return false;

  const fromIndex = getStepIndex(from);
  const toIndex = getStepIndex(to);
  if (toIndex < fromIndex || toIndex > fromIndex + 1) return false;

  return true;
}

/**
 * Auto-advance rules:
 * - entering a labor estimate marks the job Estimated
 * - assigning a technician marks the job Assigned
 * Later stages are never downgraded.
 */
export function autoStatusFromDetails(
  current: JobStatus,
  details: { estimateAmount?: number | null; proId?: string | null }
): JobStatus {
  if (isFinished(current) || isCancelled(current)) return current;

  let status = current;
  const hasEstimate = Number(details.estimateAmount ?? 0) > 0;

  if (hasEstimate && getStepIndex(status) < 1) status = "Estimated";
  if (details.proId && getStepIndex(status) < 2) status = "Assigned";

  return status;
}

/** Resolve the final status for an operator edit: auto rules win over manual picks. */
export function resolveOperatorStatus(
  current: JobStatus,
  data: { status?: JobStatus; estimateAmount?: number | null; proId?: string | null }
): JobStatus | null {
  const auto = autoStatusFromDetails(current, data);

  if (data.status && data.status !== current) {
    if (!isAllowedStatusChange(current, data.status)) return null;
    if (isCancelled(data.status)) return "Cancelled";
    if (getStepIndex(data.status) < getStepIndex(auto)) return auto;
    return data.status;
  }

  return auto;
}

export function stepProgressLabel(status: JobStatus): string {
  if (isCancelled(status)) return "Cancelled";
  const step = getStep(status);
  return `${step.index + 1} of ${JOB_STEPS.length} · ${step.short}`;
}
