import "server-only";
import { createClient } from "@/lib/supabase/server";

export type ResidentHome = {
  id: string; // apartment_residents.id
  apartmentId: string;
  number: string;
  building: string;
  floor: string | null;
  occupancy: string;
};

/** Apartments the signed-in resident is listed against in the active society. */
export async function getMyApartments(societyId: string, memberId: string): Promise<ResidentHome[]> {
  const { data, error } = await createClient()
    .from("apartment_residents")
    .select("id, occupancy, apartments!inner(id, number, buildings!inner(name), floors(label))")
    .eq("society_id", societyId)
    .eq("member_id", memberId)
    .eq("status", "active");
  if (error) throw new Error(error.message);
  type Row = { id: string; occupancy: string; apartments: { id: string; number: string; buildings: { name: string }; floors: { label: string } | null } };
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    apartmentId: r.apartments.id,
    number: r.apartments.number,
    building: r.apartments.buildings.name,
    floor: r.apartments.floors?.label ?? null,
    occupancy: r.occupancy,
  }));
}
