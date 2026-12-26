import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireSocietyAdmin } from "@/lib/auth/context";
import { getCatalogue } from "@/lib/catalogue";
import { getRequiredChecks } from "@/lib/societies";
import { AddProForm } from "@/components/society/add-pro";

export const metadata = { title: "Add a Pro" };

export default async function AddProPage(props: { searchParams: Promise<{ society?: string }> }) {
  const ctx = await requireSocietyAdmin();
  const q = await props.searchParams;
  const society = ctx.societies.find((s) => s.id === q.society) ?? ctx.societies[0];
  const [cats, checks] = await Promise.all([getCatalogue(), getRequiredChecks()]);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href={`/society?society=${society.id}`} className="inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />Pros in {society.name}</Link>
        <h1 className="mt-1 font-display text-2xl font-extrabold tracking-[-0.02em]">Add a Pro you trust</h1>
        <p className="mt-1 text-sm text-muted-foreground">Fill in their details and what you checked. It&apos;s easiest with the Pro and their photo ID in front of you.</p>
      </div>
      <AddProForm societyId={society.id} society={society.name} trades={cats.map((c) => ({ id: c.id, name: c.name }))} checks={checks} />
    </div>
  );
}
