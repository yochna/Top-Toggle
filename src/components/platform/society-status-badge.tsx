import { Badge } from "@/components/ui/badge";

const MAP = {
  onboarding: { tone: "amber", label: "Onboarding" },
  active: { tone: "green", label: "Active" },
  suspended: { tone: "red", label: "Suspended" },
  deactivated: { tone: "neutral", label: "Deactivated" },
} as const;

export function SocietyStatusBadge({ status }: { status: keyof typeof MAP }) {
  const m = MAP[status] ?? MAP.deactivated;
  return <Badge tone={m.tone}>{m.label}</Badge>;
}
