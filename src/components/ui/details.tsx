import { ChevronDown } from "lucide-react";

/** Everything that isn't needed right now, one tap away. */
export function Details({ title, hint, open, children }: { title: string; hint?: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group rounded-2xl border bg-card">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
        <span className="font-medium">{title}</span>
        <span className="min-w-0 flex-1 truncate text-right text-muted-foreground">{hint}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-5 border-t p-4">{children}</div>
    </details>
  );
}

export function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="space-y-3 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex gap-4"><dt className="w-20 shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 flex-1 whitespace-pre-line break-words">{v}</dd></div>
      ))}
    </dl>
  );
}
