import Link from "next/link";
import { cn } from "@/lib/utils";

/** For people who look after more than one society. The choice only picks from their own. */
export function SocietySwitcher({ societies, current, base }: { societies: { id: string; name: string }[]; current: string; base: string }) {
  if (societies.length < 2) return null;
  return (
    <nav aria-label="Society" className="-mx-4 flex gap-2 overflow-x-auto px-4">
      {societies.map((s) => <Link key={s.id} href={`${base}?society=${s.id}`} aria-current={s.id === current ? "page" : undefined} className={cn("inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium", s.id === current ? "border-transparent bg-brand-deep text-white" : "bg-card")}>{s.name}</Link>)}
    </nav>
  );
}
