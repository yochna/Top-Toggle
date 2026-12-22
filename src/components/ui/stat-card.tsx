import { cn } from "@/lib/utils";

export function StatCard({ label, value, icon, hint, tone = "default", className }: {
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "default" | "warning" | "danger";
  className?: string;
}) {
  return (
    <div className={cn("rounded-2xl border bg-card p-4 shadow-card", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {icon && (
          <span className={cn(
            "flex h-7 w-7 items-center justify-center rounded-md [&_svg]:size-4",
            tone === "default" && "bg-secondary text-secondary-foreground",
            tone === "warning" && "bg-amber-50 text-amber-700",
            tone === "danger" && "bg-red-50 text-red-700",
          )}>{icon}</span>
        )}
      </div>
      <div className="tabular mt-2 text-2xl font-semibold">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
