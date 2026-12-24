import Link from "next/link";
import { cn } from "@/lib/utils";

/** Pill links for switching between views of a list. */
export function FilterNav({ label, items }: { label: string; items: { href: string; label: string; active: boolean; count?: number }[] }) {
  return (
    <nav className="flex flex-wrap gap-1.5" aria-label={label}>
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.active ? "page" : undefined}
          className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm", i.active ? "border-primary bg-secondary font-medium" : "bg-card hover:border-primary/40")}>
          {i.label}{i.count !== undefined && <span className="tabular-nums text-muted-foreground">{i.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

export function Pager({ page, pages, href }: { page: number; pages: number; href: (p: number) => string }) {
  if (pages <= 1) return null;
  const link = "inline-flex min-h-9 items-center rounded-lg border bg-card px-3.5 text-sm font-medium hover:bg-muted";
  return (
    <nav className="flex items-center justify-between gap-3" aria-label="Pages">
      {page > 1 ? <Link className={link} href={href(page - 1)}>Newer</Link> : <span />}
      <span className="text-sm text-muted-foreground">Page {page} of {pages}</span>
      {page < pages ? <Link className={link} href={href(page + 1)}>Older</Link> : <span />}
    </nav>
  );
}
