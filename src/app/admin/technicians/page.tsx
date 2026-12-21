import Link from "next/link";
import { HardHat, Upload } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { TechnicianDialog, TechniciansTable, type TechnicianRow } from "@/components/admin/technicians";
import type { Availability } from "@/lib/validation/technicians";
import { todayIn } from "@/lib/utils";

export const metadata = { title: "Technicians" };

export default async function TechniciansPage() {
  const session = await requirePermission("admin", "technicians.view");
  const canManage = session.can("technicians.manage");
  const sid = session.membership.society_id;
  const supabase = createClient();
  const today = todayIn();
  const [{ data: techs, error }, { data: cats }, { data: vendors }, { data: skills }, { data: leaves }] = await Promise.all([
    supabase.from("technicians").select("id, full_name, phone, email, kind, vendor_id, max_jobs_per_day, availability, is_active, member_id").eq("society_id", sid).is("deleted_at", null).order("is_active", { ascending: false }).order("full_name"),
    supabase.from("service_categories").select("id, name").eq("society_id", sid).is("deleted_at", null).order("display_order"),
    supabase.from("vendors").select("id, name, is_active").eq("society_id", sid).is("deleted_at", null).order("name"),
    supabase.from("technician_skills").select("technician_id, category_id").eq("society_id", sid),
    supabase.from("technician_leaves").select("technician_id").eq("society_id", sid).lte("starts_on", today).gte("ends_on", today),
  ]);
  if (error) throw new Error(error.message);
  const catName = new Map((cats ?? []).map((c) => [c.id, c.name]));
  const vendorName = new Map((vendors ?? []).map((v) => [v.id, v.name]));
  const onLeave = new Set((leaves ?? []).map((l) => l.technician_id));
  const rows: TechnicianRow[] = (techs ?? []).map((t) => ({
    id: t.id,
    fullName: t.full_name,
    phone: t.phone,
    email: t.email,
    kind: t.kind,
    vendorId: t.vendor_id,
    vendorName: t.vendor_id ? vendorName.get(t.vendor_id) ?? null : null,
    maxJobsPerDay: t.max_jobs_per_day,
    availability: t.availability as Availability,
    isActive: t.is_active,
    linked: !!t.member_id,
    skills: (skills ?? []).filter((s) => s.technician_id === t.id).map((s) => ({ id: s.category_id, name: catName.get(s.category_id) ?? "?" })),
    onLeaveToday: onLeave.has(t.id),
  }));
  const categories = (cats ?? []).map((c) => ({ id: c.id, name: c.name }));
  const activeVendors = (vendors ?? []).filter((v) => v.is_active).map((v) => ({ id: v.id, name: v.name }));
  const actions = canManage ? (
    <div className="flex gap-2">
      <Button variant="outline" asChild><Link href="/admin/technicians/import"><Upload />Import</Link></Button>
      <TechnicianDialog categories={categories} vendors={activeVendors} />
    </div>
  ) : undefined;
  return (
    <>
      <PageHeader title="Technicians" description="Staff and vendor technicians who handle requests. Skills drive assignment suggestions." actions={actions} />
      {rows.length ? (
        <TechniciansTable rows={rows} canManage={canManage} />
      ) : (
        <EmptyState icon={<HardHat />} title="No technicians yet" description="Add your electricians, plumbers and other staff. They sign in to the technician app with their mobile number." action={canManage ? <TechnicianDialog categories={categories} vendors={activeVendors} /> : undefined} />
      )}
    </>
  );
}
