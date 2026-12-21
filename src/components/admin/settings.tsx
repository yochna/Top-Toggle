"use client";

import { Fragment, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Lock, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { DAYS } from "@/lib/validation/technicians";
import { holidaySchema, inviteStaffSchema, schedulingSchema, SLOT_OPTIONS, societyProfileSchema } from "@/lib/validation/settings";
import { addHoliday, inviteStaff, removeHoliday, removeStaffRole, setRolePermission, updateScheduling, updateSocietyProfile } from "@/app/admin/settings/actions";

function Field({ id, label, error, children, hint }: { id: string; label: string; error?: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <FieldError message={error} />
    </div>
  );
}

export function ProfileForm({ initial, readOnly }: { initial: z.input<typeof societyProfileSchema>; readOnly: boolean }) {
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof societyProfileSchema>>({ resolver: zodResolver(societyProfileSchema), defaultValues: initial });
  const e = form.formState.errors;
  return (
    <form noValidate className="max-w-2xl space-y-4" onSubmit={form.handleSubmit((v) => run(() => updateSocietyProfile(v), { form }))}>
      <fieldset disabled={readOnly} className="space-y-4">
        <Field id="s-name" label="Society name" error={e.name?.message}><Input id="s-name" {...form.register("name")} /></Field>
        <Field id="s-addr" label="Address" error={e.addressLine?.message}><Input id="s-addr" {...form.register("addressLine")} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="s-city" label="City"><Input id="s-city" {...form.register("city")} /></Field>
          <Field id="s-state" label="State"><Input id="s-state" {...form.register("state")} /></Field>
          <Field id="s-pin" label="PIN code" error={e.pincode?.message}><Input id="s-pin" inputMode="numeric" {...form.register("pincode")} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="s-email" label="Office email" error={e.contactEmail?.message}><Input id="s-email" type="email" {...form.register("contactEmail")} /></Field>
          <Field id="s-phone" label="Office phone" error={e.contactPhone?.message}><Input id="s-phone" type="tel" {...form.register("contactPhone")} /></Field>
        </div>
      </fieldset>
      {!readOnly && <Button type="submit" loading={pending}>Save profile</Button>}
    </form>
  );
}

export function SchedulingForm({ initial, readOnly }: { initial: z.input<typeof schedulingSchema>; readOnly: boolean }) {
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof schedulingSchema>>({ resolver: zodResolver(schedulingSchema), defaultValues: initial });
  const e = form.formState.errors;
  const days = (form.watch("workingDays") ?? []).map(Number);
  const toggles = [
    ["emergencyEnabled", "Accept emergency requests", "Shown to residents as a separate, always-available option."],
    ["shareBookingsWithHousehold", "Household members see each other's requests", "Everyone listed in the same flat can follow its bookings."],
    ["techniciansSetOwnAvailability", "Technicians can mark themselves busy or off duty", "Admins can always override."],
  ] as const;
  return (
    <form noValidate className="max-w-2xl space-y-6" onSubmit={form.handleSubmit((v) => run(() => updateScheduling(v), { form }))}>
      <fieldset disabled={readOnly} className="space-y-6">
        <div>
          <Label>Working days</Label>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Working days">
            {DAYS.map((d, i) => {
              const on = days.includes(i + 1);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => form.setValue("workingDays", on ? days.filter((x) => x !== i + 1) : [...days, i + 1], { shouldValidate: true })}
                  className={cn("h-10 w-12 rounded-lg border text-sm", on ? "border-primary bg-secondary font-medium text-secondary-foreground" : "hover:bg-muted")}
                >
                  {d}
                </button>
              );
            })}
          </div>
          <FieldError message={e.workingDays?.message} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="w-start" label="Opens at" error={e.workStart?.message}><Input id="w-start" type="time" {...form.register("workStart")} /></Field>
          <Field id="w-end" label="Closes at" error={e.workEnd?.message}><Input id="w-end" type="time" {...form.register("workEnd")} /></Field>
          <Field id="w-slot" label="Slot length">
            <NativeSelect id="w-slot" {...form.register("slotMinutes")}>
              {SLOT_OPTIONS.map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} hr${m > 60 ? "s" : ""}`}</option>)}
            </NativeSelect>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="w-max" label="Bookings per slot" error={e.maxBookingsPerSlot?.message} hint="Across all services."><Input id="w-max" type="number" {...form.register("maxBookingsPerSlot")} /></Field>
          <Field id="w-hor" label="Book up to (days ahead)" error={e.bookingHorizonDays?.message}><Input id="w-hor" type="number" {...form.register("bookingHorizonDays")} /></Field>
          <Field id="w-cc" label="Cancel until (hours before)" error={e.cancelCutoffHours?.message}><Input id="w-cc" type="number" {...form.register("cancelCutoffHours")} /></Field>
          <Field id="w-rc" label="Reschedule until (hours before)" error={e.rescheduleCutoffHours?.message}><Input id="w-rc" type="number" {...form.register("rescheduleCutoffHours")} /></Field>
        </div>
        <div className="divide-y rounded-lg border">
          {toggles.map(([k, label, hint]) => (
            <label key={k} className="flex items-center justify-between gap-4 px-3 py-3 text-sm">
              <span><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
              <Switch checked={!!form.watch(k)} onCheckedChange={(c) => form.setValue(k, c)} disabled={readOnly} />
            </label>
          ))}
        </div>
        {form.watch("emergencyEnabled") && (
          <Field id="w-eph" label="Emergency contact number" error={e.emergencyContactPhone?.message} hint="Shown to residents next to the emergency option.">
            <Input id="w-eph" type="tel" className="max-w-xs" {...form.register("emergencyContactPhone")} />
          </Field>
        )}
      </fieldset>
      {!readOnly && <Button type="submit" loading={pending}>Save scheduling</Button>}
    </form>
  );
}

export type HolidayRow = { id: string; holidayOn: string; name: string; allowsEmergency: boolean };

export function HolidaysPanel({ holidays, readOnly }: { holidays: HolidayRow[]; readOnly: boolean }) {
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof holidaySchema>>({ resolver: zodResolver(holidaySchema), defaultValues: { allowsEmergency: true } });
  const e = form.formState.errors;
  return (
    <div className="max-w-2xl space-y-4">
      {!readOnly && (
        <form noValidate className="grid gap-3 sm:grid-cols-[160px_1fr_auto] sm:items-end" onSubmit={form.handleSubmit((v) => run(() => addHoliday(v), { form, onSuccess: () => form.reset({ allowsEmergency: true }) }))}>
          <Field id="h-date" label="Date" error={e.holidayOn?.message}><Input id="h-date" type="date" {...form.register("holidayOn")} /></Field>
          <Field id="h-name" label="Holiday" error={e.name?.message}><Input id="h-name" placeholder="Diwali" {...form.register("name")} /></Field>
          <Button type="submit" variant="outline" loading={pending}>Add</Button>
        </form>
      )}
      {holidays.length ? (
        <ul className="divide-y rounded-lg border">
          {holidays.map((h) => (
            <li key={h.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <span className="w-28 font-medium tabular">{h.holidayOn}</span>
              <span className="flex-1">{h.name}</span>
              {h.allowsEmergency && <Badge tone="outline">Emergencies OK</Badge>}
              {!readOnly && <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Remove ${h.name}`} disabled={pending} onClick={() => run(() => removeHoliday(h.id))}><Trash2 /></Button>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No upcoming holidays. Regular bookings aren't offered on holidays.</p>
      )}
    </div>
  );
}

export type StaffRow = { userId: string; name: string; email: string | null; roles: { key: string; name: string }[]; isMe: boolean };

function InviteStaffDialog() {
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof inviteStaffSchema>>({ resolver: zodResolver(inviteStaffSchema), defaultValues: { role: "helpdesk" } });
  const e = form.formState.errors;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><UserPlus />Add team member</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add team member</DialogTitle>
          <DialogDescription>New people get an email to set a password. Existing accounts get access straight away.</DialogDescription>
        </DialogHeader>
        <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => run(() => inviteStaff(v), { form, onSuccess: () => { setOpen(false); form.reset({ role: "helpdesk" }); } }))}>
          <Field id="i-email" label="Email" error={e.email?.message}><Input id="i-email" type="email" {...form.register("email")} /></Field>
          <Field id="i-name" label="Name (optional)"><Input id="i-name" {...form.register("fullName")} /></Field>
          <Field id="i-role" label="Role">
            <NativeSelect id="i-role" {...form.register("role")}>
              <option value="helpdesk">Helpdesk / reception</option>
              <option value="society_admin">Society administrator</option>
            </NativeSelect>
          </Field>
          <DialogFooter><Button type="submit" loading={pending}>Add</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemoveRole({ s, role }: { s: StaffRow; role: { key: string; name: string } }) {
  const { pending, run } = useAction();
  return (
    <Badge tone={role.key === "society_admin" ? "green" : "blue"} className="pr-1">
      {role.name}
      {!s.isMe && (
        <button
          className="ml-0.5 rounded-full px-1 hover:bg-black/10 disabled:opacity-50"
          disabled={pending}
          aria-label={`Remove ${role.name} from ${s.name}`}
          onClick={() => {
            if (confirm(`Remove ${role.name} access from ${s.name}?`)) run(() => removeStaffRole(s.userId, role.key));
          }}
        >
          ×
        </button>
      )}
    </Badge>
  );
}

export function TeamPanel({ staff }: { staff: StaffRow[] }) {
  return (
    <div className="max-w-3xl space-y-4">
      <InviteStaffDialog />
      <ul className="divide-y rounded-lg border bg-card">
        {staff.map((s) => (
          <li key={s.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{s.name}{s.isMe && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}</div>
              {s.email && s.email !== s.name && <div className="text-xs text-muted-foreground">{s.email}</div>}
            </div>
            <div className="flex flex-wrap gap-1">{s.roles.map((r) => <RemoveRole key={r.key} s={s} role={r} />)}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type RoleCol = { id: string; key: string; name: string; permissions: string[] };
export type PermRow = { key: string; description: string };

function PermToggle({ role, perm, on }: { role: RoleCol; perm: string; on: boolean }) {
  const { pending, run } = useAction();
  if (role.key === "society_admin") return on ? <Lock className="mx-auto h-3.5 w-3.5 text-muted-foreground" aria-label="Always on" /> : null;
  return (
    <input
      type="checkbox"
      className="h-4 w-4 accent-[hsl(var(--primary))]"
      checked={on}
      disabled={pending}
      aria-label={`${role.name}: ${perm}`}
      onChange={(ev) => run(() => setRolePermission(role.id, perm, ev.target.checked))}
    />
  );
}

export function RolesMatrix({ roles, permissions }: { roles: RoleCol[]; permissions: PermRow[] }) {
  const groups = Array.from(new Set(permissions.map((p) => p.key.split(".")[0])));
  return (
    <div className="space-y-3">
      <p className="max-w-2xl text-sm text-muted-foreground">
        What each role can do in this society. Administrator permissions are fixed so nobody gets locked out. Changes apply on the person's next page load.
      </p>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-background text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-left font-medium">Permission</th>
              {roles.map((r) => <th key={r.id} className="px-3 py-2 text-center font-medium">{r.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g}>
                <tr className="border-t bg-background/60"><td colSpan={roles.length + 1} className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{g}</td></tr>
                {permissions.filter((p) => p.key.startsWith(`${g}.`)).map((p) => (
                  <tr key={p.key} className="border-t">
                    <td className="px-4 py-2">{p.description}<span className="ml-2 font-mono text-[11px] text-muted-foreground">{p.key}</span></td>
                    {roles.map((r) => <td key={r.id} className="px-3 py-2 text-center"><PermToggle role={r} perm={p.key} on={r.permissions.includes(p.key)} /></td>)}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
