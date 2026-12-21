import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Pencil } from "lucide-react";
import { requirePermission } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActiveToggle, AvailabilitySelect, LeavesPanel, TechnicianDialog, WeeklyHoursEditor } from "@/components/admin/technicians";
import { AVAILABILITY_LABEL, type Availability } from "@/lib/validation/technicians";
import { uuidSchema } from "@/lib/validation/common";
import { todayIn } from "@/lib/utils";

export const metadata = { title: "Technician" };

export default async function TechnicianPage({ params }: { params: { id: string } }) {
  const session = await requirePermission("admin", "technicians.view");
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const canManage = session.can("technicians.manage");
  const sid = session.membership.society_id;
  const supabase = createClient();
  const [{ data: t }, { data: cats }, { data: vendors }, { data: skills }, { data: hours }, { data: leaves }, { data: settings }] = await Promise.all([
    supabase.from("technicians").select("*").eq("id", params.id).eq("society_id", sid).maybeSingle(),
    supabase.from("service_categories").select("id, name").eq("society_id", sid).is("deleted_at", null).order("display_order"),
    supabase.from("vendors").select("id, name").eq("society_id", sid).eq("is_active", true).is("deleted_at", null).order("name"),
    supabase.from("technician_skills").select("category_id").eq("technician_id", params.id),
    supabase.from("technician_availability").select("day_of_week, start_time, end_time").eq("technician_id", params.id).order("day_of_week"),
    supabase.from("technician_leaves").select("id, starts_on, ends_on, reason").eq("technician_id", params.id).gte("ends_on", todayIn()).order("starts_on"),
    supabase.from("society_settings").select("work_start, work_end").eq("society_id", sid).maybeSingle(),
  ]);
  if (!t) notFound();
  const catName = new Map((cats ?? []).map((c) => [c.id, c.name]));
  const vendor = (vendors ?? []).find((v) => v.id === t.vendor_id);
  const row = {
    id: t.id,
    fullName: t.full_name,
    phone: t.phone,
    email: t.email,
    kind: t.kind,
    vendorId: t.vendor_id,
    vendorName: vendor?.name ?? null,
    maxJobsPerDay: t.max_jobs_per_day,
    availability: t.availability as Availability,
    isActive: t.is_active,
    linked: !!t.member_id,
    skills: (skills ?? []).map((s) => ({ id: s.category_id, name: catName.get(s.category_id) ?? "?" })),
    onLeaveToday: false,
  };
  return (
    <>
      <Link href="/admin/technicians" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" />Technicians</Link>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            {row.fullName}
            {!row.isActive && <Badge>Inactive</Badge>}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{[row.phone, row.email, row.vendorName ?? "Society staff"].filter(Boolean).join(" · ")}</p>
          <div className="mt-2 flex flex-wrap gap-1">
            {row.skills.map((s) => <Badge key={s.id} tone="outline">{s.name}</Badge>)}
            <Badge tone={row.linked ? "green" : "amber"}>{row.linked ? "Using the app" : "Hasn't signed in yet"}</Badge>
          </div>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            {row.isActive && <AvailabilitySelect id={row.id} value={row.availability} />}
            <TechnicianDialog categories={(cats ?? []).map((c) => ({ id: c.id, name: c.name }))} vendors={vendors ?? []} technician={row} trigger={<Button variant="outline"><Pencil />Edit</Button>} />
            <ActiveToggle id={row.id} active={row.isActive} />
          </div>
        )}
        {!canManage && <Badge>{AVAILABILITY_LABEL[row.availability]}</Badge>}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Working hours</CardTitle>
            <CardDescription>Used for scheduling and assignment suggestions.</CardDescription>
          </CardHeader>
          <CardContent>
            <WeeklyHoursEditor
              id={row.id}
              canManage={canManage}
              initial={(hours ?? []).map((h) => ({ day: h.day_of_week, start: h.start_time, end: h.end_time }))}
              defaultStart={(settings?.work_start ?? "09:00").slice(0, 5)}
              defaultEnd={(settings?.work_end ?? "19:00").slice(0, 5)}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Leave</CardTitle>
            <CardDescription>Technicians on leave are not suggested for jobs on those days.</CardDescription>
          </CardHeader>
          <CardContent>
            <LeavesPanel id={row.id} canManage={canManage} leaves={(leaves ?? []).map((l) => ({ id: l.id, startsOn: l.starts_on, endsOn: l.ends_on, reason: l.reason }))} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
