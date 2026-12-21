import Link from "next/link";
import { Upload, Users } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { ResidentDialog, ResidentsTable, type FlatOption, type ResidentRow } from "@/components/admin/residents";

type Named = { name: string };
type Apt = { number: string; buildings: Named | Named[] | null };

export const metadata = { title: "Residents" };

export default async function ResidentsPage({ searchParams }: { searchParams: { view?: string } }) {
  const session = await requirePermission("admin", "residents.view");
  const canManage = session.can("residents.manage");
  const sid = session.membership.society_id;
  const view = searchParams.view === "former" ? "former" : "active";
  const supabase = createClient();

  const [{ data: residents, error }, { data: apts, error: e2 }, { count: formerCount }] = await Promise.all([
    supabase
      .from("apartment_residents")
      .select("id, full_name, email, phone, occupancy, is_primary, status, member_id, moved_in_on, moved_out_on, apartment_id, apartments(number, buildings(name))")
      .eq("society_id", sid)
      .eq("status", view)
      .order("full_name"),
    supabase.from("apartments").select("id, number, buildings(name)").eq("society_id", sid).is("deleted_at", null).order("number"),
    supabase.from("apartment_residents").select("id", { count: "exact", head: true }).eq("society_id", sid).eq("status", "former"),
  ]);
  if (error || e2) throw new Error((error ?? e2)!.message);

  const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? x[0] ?? null : x);
  const rows: ResidentRow[] = (residents ?? []).map((r) => {
    const apt = one(r.apartments as unknown as Apt | Apt[] | null);
    return {
      id: r.id,
      fullName: r.full_name,
      email: r.email,
      phone: r.phone,
      occupancy: r.occupancy,
      isPrimary: r.is_primary,
      status: r.status,
      linked: !!r.member_id,
      movedInOn: r.moved_in_on,
      movedOutOn: r.moved_out_on,
      apartmentId: r.apartment_id,
      flat: apt?.number ?? "—",
      tower: one(apt?.buildings ?? null)?.name ?? "",
    };
  });
  const flats: FlatOption[] = (apts ?? []).map((a) => ({ id: a.id, label: `${one(a.buildings as unknown as Named | Named[] | null)?.name ?? ""} · ${a.number}` }));
  flats.sort((x, y) => x.label.localeCompare(y.label, undefined, { numeric: true }));

  const actions = canManage ? (
    <div className="flex gap-2">
      <Button variant="outline" asChild>
        <Link href="/admin/residents/import"><Upload />Import</Link>
      </Button>
      <ResidentDialog flats={flats} />
    </div>
  ) : undefined;

  return (
    <>
      <PageHeader title="Residents" description="People who live in your society. Anyone listed here can sign up with the same email or mobile and is linked to their flat automatically." actions={actions} />
      <div className="mb-4 flex gap-1 text-sm" role="tablist">
        {(["active", "former"] as const).map((v) => (
          <Link
            key={v}
            role="tab"
            aria-selected={view === v}
            href={v === "active" ? "/admin/residents" : "/admin/residents?view=former"}
            className={`rounded-full px-3 py-1.5 ${view === v ? "bg-secondary font-medium text-secondary-foreground" : "text-muted-foreground hover:bg-muted"}`}
          >
            {v === "active" ? "Current" : `Moved out${formerCount ? ` (${formerCount})` : ""}`}
          </Link>
        ))}
      </div>
      {!flats.length && canManage ? (
        <EmptyState icon={<Users />} title="Add flats first" description="Residents belong to a flat. Set up your towers and flats, then add or import residents." action={<Button asChild><Link href="/admin/buildings">Go to Buildings</Link></Button>} />
      ) : (
        <ResidentsTable rows={rows} flats={flats} canManage={canManage} view={view} />
      )}
    </>
  );
}
