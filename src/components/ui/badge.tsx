import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
  {
    variants: {
      tone: {
        neutral: "border-transparent bg-muted text-foreground/80",
        green: "border-transparent bg-secondary text-secondary-foreground",
        blue: "border-transparent bg-sky-50 text-sky-800",
        amber: "border-transparent bg-amber-50 text-amber-800",
        red: "border-transparent bg-red-50 text-red-700",
        violet: "border-transparent bg-violet-50 text-violet-800",
        outline: "bg-card text-foreground",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
