import Link from "next/link";
import { Eye, IndianRupee, TrendingUp, TriangleAlert, type LucideIcon } from "lucide-react";
import { MIN_BOOKINGS, type Insight, type InsightKind } from "@/lib/insights";
import { cn } from "@/lib/utils";

const KIND: Record<InsightKind, readonly [LucideIcon, string, string]> = {
  act: [TriangleAlert, "Needs action", "bg-red-100 text-red-700"],
  price: [IndianRupee, "Review a price", "bg-brand-spark/25 text-amber-900"],
  watch: [Eye, "Worth knowing", "bg-sky-100 text-sky-800"],
  good: [TrendingUp, "Going well", "bg-brand-mint text-brand-deep"],
};

/** Each line shows what it is based on. With too few bookings it says so instead of guessing. */
export function InsightList({ items, bookings }: { items: Insight[]; bookings: number }) {
  const few = bookings < MIN_BOOKINGS;
  if (!items.length || few) {
    return (
      <div className="space-y-3">
        {items.length > 0 && <Cards items={items} />}
        <p className="rounded-2xl border border-dashed bg-card px-5 py-6 text-sm text-muted-foreground">
          {few ? `Trends and price suggestions start at ${MIN_BOOKINGS} bookings in the period. You have ${bookings}, which is too few to trust.` : "Nothing stands out in this period."}
        </p>
      </div>
    );
  }
  return <Cards items={items} />;
}

function Cards({ items }: { items: Insight[] }) {
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {items.map((i) => {
        const [I, label, tone] = KIND[i.kind];
        return (
          <li key={i.id} className="flex gap-4 rounded-2xl border bg-card p-4">
            <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tone)}><I className="h-5 w-5" aria-hidden /></span>
            <div className="min-w-0 text-sm">
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              <h3 className="font-semibold">{i.title}</h3>
              <p className="mt-0.5 text-muted-foreground">{i.why}</p>
              {i.suggestion && <p className="mt-2">{i.suggestion}</p>}
              {i.kind === "price" && <Link href="/admin/services" className="mt-2 inline-block font-medium text-brand-deep underline underline-offset-4">Open prices</Link>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
