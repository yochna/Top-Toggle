import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/validation/common";
import { Button } from "@/components/ui/button";
import { AddFlatDialog, ArchiveTowerButton, BuildingDialog, FlatsTable, GenerateFlatsDialog, type FlatRow } from "@/components/admin/buildings";

export default async function TowerPage({ params }: { params: { id: string } }) {
  const { membership } = await requirePermission("admin", "structure.manage");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const supabase = createClient();
  const { data: b } = await supabase.from("buildings").select("id, name, code").eq("id", params.id).eq("society_id", membership.society_id).is("deleted_at", null).maybeSingle();
  if (!b) notFound();
  const [{ data: apts }, { data: res }] = await Promise.all([
    supabase.from("apartments").select("id, number, is_occupied, floors(label, level)").eq("building_id", b.id).is("deleted_at", null),
    supabase.from("apartment_residents").select("apartment_id").eq("society_id", membership.society_id).eq("status", "active"),
  ]);
  const counts = new Map<string, number>();
  (res ?? []).forEach((r) => counts.set(r.apartment_id, (counts.get(r.apartment_id) ?? 0) + 1));
  type A = { id: string; number: string; is_occupied: boolean; floors: { label: string; level: number } | null };
  const rows: FlatRow[] = ((apts ?? []) as unknown as A[])
    .map((a) => ({ id: a.id, number: a.number, floor: a.floors?.label ?? null, level: a.floors?.level ?? null, occupied: a.is_occupied, residents: counts.get(a.id) ?? 0 }))
    .sort((x, y) => (x.level ?? 0) - (y.level ?? 0) || x.number.localeCompare(y.number, "en", { numeric: true }));
  const towerCode = b.code || b.name.replace(/^tower\s*/i, "").trim() || b.name;

  return (
    <>
      <Link href="/admin/buildings" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Buildings</Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{b.name}</h1>
        <span className="text-sm text-muted-foreground">{rows.length} flats</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <BuildingDialog building={b} trigger={<Button variant="ghost"><Pencil />Rename</Button>} />
          <ArchiveTowerButton id={b.id} />
          <AddFlatDialog buildingId={b.id} />
          <GenerateFlatsDialog buildingId={b.id} towerCode={towerCode} />
        </div>
      </div>
      <FlatsTable rows={rows} />
    </>
  );
}
