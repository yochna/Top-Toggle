"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import type { ColumnDef } from "@tanstack/react-table";
import { CalendarOff, HardHat, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { DataTable } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { AVAILABILITY, AVAILABILITY_LABEL, DAYS, leaveSchema, technicianSchema, type Availability } from "@/lib/validation/technicians";
import { addLeave, createTechnician, removeLeave, saveWeeklyHours, setAvailability, setTechnicianActive, updateTechnician } from "@/app/admin/technicians/actions";

export type Option = { id: string; name: string };
export type TechnicianRow = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  kind: "staff" | "vendor";
  vendorId: string | null;
  vendorName: string | null;
  maxJobsPerDay: number;
  availability: Availability;
  isActive: boolean;
  linked: boolean;
  skills: Option[];
  onLeaveToday: boolean;
};

const AVAIL_TONE: Record<Availability, "green" | "amber" | "violet" | "neutral"> = { available: "green", busy: "amber", on_leave: "violet", off_duty: "neutral" };

export function TechnicianDialog({ categories, vendors, technician, trigger }: { categories: Option[]; vendors: Option[]; technician?: TechnicianRow; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof technicianSchema>>({
    resolver: zodResolver(technicianSchema),
    defaultValues: {
      fullName: technician?.fullName ?? "",
      phone: technician?.phone ?? "",
      email: technician?.email ?? "",
      kind: technician?.kind ?? "staff",
      vendorId: technician?.vendorId ?? "",
      maxJobsPerDay: technician?.maxJobsPerDay ?? 8,
      skills: technician?.skills.map((s) => s.id) ?? [],
    },
  });
  const e = form.formState.errors;
  const kind = form.watch("kind");
  const skills = form.watch("skills") ?? [];
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button><Plus />Add technician</Button>}</DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{technician ? "Edit technician" : "Add technician"}</DialogTitle>
          <DialogDescription>They sign in to the technician app with this mobile number or email.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={form.handleSubmit((v) =>
            run(() => (technician ? updateTechnician(technician.id, v) : createTechnician(v)), {
              form,
              onSuccess: () => {
                setOpen(false);
                if (!technician) form.reset();
              },
            }),
          )}
        >
          <div className="space-y-1.5">
            <Label htmlFor="t-name">Full name</Label>
            <Input id="t-name" autoComplete="off" aria-invalid={!!e.fullName} {...form.register("fullName")} />
            <FieldError message={e.fullName?.message} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="t-phone">Mobile</Label>
              <Input id="t-phone" type="tel" inputMode="tel" aria-invalid={!!e.phone} {...form.register("phone")} />
              <FieldError message={e.phone?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-email">Email <span className="text-muted-foreground">(optional)</span></Label>
              <Input id="t-email" type="email" autoComplete="off" aria-invalid={!!e.email} {...form.register("email")} />
              <FieldError message={e.email?.message} />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_1fr_120px]">
            <div className="space-y-1.5">
              <Label htmlFor="t-kind">Employed as</Label>
              <NativeSelect id="t-kind" {...form.register("kind")}>
                <option value="staff">Society staff</option>
                <option value="vendor" disabled={!vendors.length}>Vendor technician</option>
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-vendor">Vendor</Label>
              <NativeSelect id="t-vendor" disabled={kind !== "vendor"} aria-invalid={!!e.vendorId} {...form.register("vendorId")}>
                <option value="">—</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </NativeSelect>
              <FieldError message={e.vendorId?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-max">Jobs / day</Label>
              <Input id="t-max" type="number" min={1} max={50} {...form.register("maxJobsPerDay")} />
              <FieldError message={e.maxJobsPerDay?.message} />
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Skills</legend>
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => {
                const on = skills.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => form.setValue("skills", on ? skills.filter((s) => s !== c.id) : [...skills, c.id])}
                    className={cn("rounded-full border px-3 py-1.5 text-sm transition-colors", on ? "border-primary bg-secondary text-secondary-foreground" : "hover:bg-muted")}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">Used to suggest the right technician for each request.</p>
          </fieldset>
          <DialogFooter>
            <Button type="submit" loading={pending}>{technician ? "Save" : "Add technician"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AvailabilitySelect({ id, value, disabled }: { id: string; value: Availability; disabled?: boolean }) {
  const { pending, run } = useAction();
  return (
    <NativeSelect
      aria-label="Availability"
      className="h-8 w-32 text-xs"
      value={value}
      disabled={disabled || pending}
      onChange={(ev) => run(() => setAvailability(id, ev.target.value))}
      onClick={(ev) => ev.stopPropagation()}
    >
      {AVAILABILITY.map((a) => <option key={a} value={a}>{AVAILABILITY_LABEL[a]}</option>)}
    </NativeSelect>
  );
}

export function TechniciansTable({ rows, canManage }: { rows: TechnicianRow[]; canManage: boolean }) {
  const columns: ColumnDef<TechnicianRow, unknown>[] = [
    {
      accessorKey: "fullName",
      header: "Technician",
      cell: ({ row: { original: t } }) => (
        <Link href={`/admin/technicians/${t.id}`} className="block min-w-0 hover:underline">
          <div className="flex items-center gap-2 font-medium">
            {t.fullName}
            {!t.isActive && <Badge tone="neutral">Inactive</Badge>}
          </div>
          <div className="text-xs text-muted-foreground">{t.phone}{t.vendorName ? ` · ${t.vendorName}` : " · Staff"}</div>
        </Link>
      ),
    },
    {
      id: "skills",
      accessorFn: (t) => t.skills.map((s) => s.name).join(" "),
      header: "Skills",
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex max-w-xs flex-wrap gap-1">
          {row.original.skills.length ? row.original.skills.map((s) => <Badge key={s.id} tone="outline">{s.name}</Badge>) : <span className="text-xs text-amber-700">No skills set</span>}
        </div>
      ),
    },
    {
      accessorKey: "availability",
      header: "Status",
      cell: ({ row: { original: t } }) =>
        t.onLeaveToday ? <Badge tone="violet">On leave today</Badge> : canManage && t.isActive ? <AvailabilitySelect id={t.id} value={t.availability} /> : <Badge tone={AVAIL_TONE[t.availability]}>{AVAILABILITY_LABEL[t.availability]}</Badge>,
    },
    { accessorKey: "maxJobsPerDay", header: "Jobs / day", cell: ({ row }) => <span className="tabular">{row.original.maxJobsPerDay}</span> },
    { accessorKey: "linked", header: "App", cell: ({ row }) => (row.original.linked ? <Badge tone="green">Signed in</Badge> : <Badge tone="amber">Not yet</Badge>) },
  ];
  return <DataTable columns={columns} data={rows} searchPlaceholder="Search name, mobile, skill…" empty={<span className="inline-flex items-center gap-2"><HardHat className="h-4 w-4" />No technicians yet.</span>} pageSize={50} />;
}

export function ActiveToggle({ id, active }: { id: string; active: boolean }) {
  const { pending, run } = useAction();
  return (
    <Button
      variant={active ? "ghost" : "secondary"}
      className={active ? "text-destructive hover:text-destructive" : ""}
      loading={pending}
      onClick={() => {
        if (!active || confirm("Deactivate this technician? They lose access to the technician app. Their job history is kept.")) run(() => setTechnicianActive(id, !active));
      }}
    >
      {active ? "Deactivate" : "Reactivate"}
    </Button>
  );
}

export type HoursRow = { day: number; start: string; end: string };

export function WeeklyHoursEditor({ id, initial, canManage, defaultStart, defaultEnd }: { id: string; initial: HoursRow[]; canManage: boolean; defaultStart: string; defaultEnd: string }) {
  const { pending, run } = useAction();
  const [rows, setRows] = useState<Record<number, HoursRow | null>>(() => Object.fromEntries(DAYS.map((_, i) => [i + 1, initial.find((r) => r.day === i + 1) ?? null])));
  const custom = initial.length > 0;
  return (
    <div className="space-y-3">
      {!custom && <p className="text-sm text-muted-foreground">Follows society working hours. Set days below to use a custom schedule.</p>}
      <ul className="divide-y rounded-lg border">
        {DAYS.map((d, i) => {
          const day = i + 1;
          const r = rows[day];
          return (
            <li key={d} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <span className="w-10 text-sm font-medium">{d}</span>
              <Switch
                checked={!!r}
                disabled={!canManage}
                aria-label={`Works on ${d}`}
                onCheckedChange={(on) => setRows((s) => ({ ...s, [day]: on ? { day, start: defaultStart, end: defaultEnd } : null }))}
              />
              {r ? (
                <div className="flex items-center gap-2 text-sm">
                  <Input type="time" className="h-8 w-28" value={r.start.slice(0, 5)} disabled={!canManage} aria-label={`${d} start`} onChange={(ev) => setRows((s) => ({ ...s, [day]: { ...r, start: ev.target.value } }))} />
                  <span>to</span>
                  <Input type="time" className="h-8 w-28" value={r.end.slice(0, 5)} disabled={!canManage} aria-label={`${d} end`} onChange={(ev) => setRows((s) => ({ ...s, [day]: { ...r, end: ev.target.value } }))} />
                </div>
              ) : (
                <span className="text-sm text-muted-foreground">Off</span>
              )}
            </li>
          );
        })}
      </ul>
      {canManage && (
        <div className="flex gap-2">
          <Button loading={pending} onClick={() => run(() => saveWeeklyHours(id, Object.values(rows).filter(Boolean)))}>Save hours</Button>
          {custom && <Button variant="ghost" disabled={pending} onClick={() => run(() => saveWeeklyHours(id, []), { onSuccess: () => setRows(Object.fromEntries(DAYS.map((_, i) => [i + 1, null]))) })}>Use society hours</Button>}
        </div>
      )}
    </div>
  );
}

export type LeaveRow = { id: string; startsOn: string; endsOn: string; reason: string | null };

export function LeavesPanel({ id, leaves, canManage }: { id: string; leaves: LeaveRow[]; canManage: boolean }) {
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof leaveSchema>>({ resolver: zodResolver(leaveSchema) });
  const e = form.formState.errors;
  return (
    <div className="space-y-4">
      {leaves.length ? (
        <ul className="divide-y rounded-lg border">
          {leaves.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <CalendarOff className="h-4 w-4 text-muted-foreground" />
              <span className="font-medium">{l.startsOn === l.endsOn ? l.startsOn : `${l.startsOn} → ${l.endsOn}`}</span>
              <span className="truncate text-muted-foreground">{l.reason}</span>
              {canManage && (
                <Button variant="ghost" size="icon" className="ml-auto h-8 w-8" aria-label="Remove leave" disabled={pending} onClick={() => run(() => removeLeave(id, l.id))}>
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No upcoming leave.</p>
      )}
      {canManage && (
        <form noValidate className="grid gap-3 sm:grid-cols-[150px_150px_1fr_auto] sm:items-end" onSubmit={form.handleSubmit((v) => run(() => addLeave(id, v), { form, onSuccess: () => form.reset() }))}>
          <div className="space-y-1.5"><Label htmlFor="l-from">From</Label><Input id="l-from" type="date" {...form.register("startsOn")} /><FieldError message={e.startsOn?.message} /></div>
          <div className="space-y-1.5"><Label htmlFor="l-to">To</Label><Input id="l-to" type="date" {...form.register("endsOn")} /><FieldError message={e.endsOn?.message} /></div>
          <div className="space-y-1.5"><Label htmlFor="l-why">Reason <span className="text-muted-foreground">(optional)</span></Label><Input id="l-why" {...form.register("reason")} /></div>
          <Button type="submit" variant="outline" loading={pending}>Add leave</Button>
        </form>
      )}
    </div>
  );
}
