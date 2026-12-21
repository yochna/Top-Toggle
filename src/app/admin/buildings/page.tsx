import { Building2 } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { BuildingDialog, TowerGrid, type TowerCard } from "@/components/admin/buildings";

export const metadata = { title: "Buildings" };

export default async function BuildingsPage() {
  const { membership } = await requirePermission("admin", "structure.manage");
  const supabase = createClient();
  const sid = membership.society_id;
  const [{ data: buildings, error }, { data: apts }, { data: floors }, { data: res }] = await Promise.all([
    supabase.from("buildings").select("id, name, code").eq("society_id", sid).is("deleted_at", null).order("display_order").order("name"),
    supabase.from("apartments").select("id, building_id").eq("society_id", sid).is("deleted_at", null),
    supabase.from("floors").select("building_id").eq("society_id", sid),
    supabase.from("apartment_residents").select("apartment_id").eq("society_id", sid).eq("status", "active"),
  ]);
  if (error) throw new Error(error.message);
  const aptBuilding = new Map((apts ?? []).map((a) => [a.id, a.building_id]));
  const towers: TowerCard[] = (buildings ?? []).map((b) => ({
    ...b,
    floors: (floors ?? []).filter((f) => f.building_id === b.id).length,
    flats: (apts ?? []).filter((a) => a.building_id === b.id).length,
    residents: (res ?? []).filter((r) => aptBuilding.get(r.apartment_id) === b.id).length,
  }));
  return (
    <>
      <PageHeader title="Buildings" description="Towers, floors and flats in your society." actions={<BuildingDialog />} />
      {towers.length ? (
        <TowerGrid towers={towers} />
      ) : (
        <EmptyState icon={<Building2 />} title="No towers yet" description="Add your first tower, then generate its flats in one step." action={<BuildingDialog />} />
      )}
    </>
  );
}
