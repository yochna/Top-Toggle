"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FieldError } from "@/components/ui/misc";
import { useAction } from "@/lib/use-action";
import { addHoliday, removeHoliday, saveSettings, setStaffActive, setStaffRole } from "@/lib/actions/admin";
import { SLOT_OPTIONS } from "@/lib/validation/settings";
import { cn } from "@/lib/utils";
import { reach } from "@/lib/reach";

export type SettingsValues = {
  businessName: string; supportPhone: string; supportEmail: string; /** Undefined until its database column exists. */ businessUpiId?: string; workingDays: number[]; workStart: string; workEnd: string;
  slotMinutes: number; maxBookingsPerSlot: number; bookingHorizonDays: number; travelBufferMinutes: number; slotLeadMinutes: number;
  emergencyEnabled: boolean; unclaimedAlertMinutes: number; lateAlertMinutes: number; overrunAlertMinutes: number; paymentAlertMinutes: number; unsettledAlertHours: number; defaultRadiusKm: number; maxRadiusKm: number;
};

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function SettingsForm({ initial }: { initial: SettingsValues }) {
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const router = useRouter();
  const set = <K extends keyof SettingsValues>(k: K, val: SettingsValues[K]) => setV((p) => ({ ...p, [k]: val }));
  const num = (k: keyof SettingsValues, label: string, hint?: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`s-${k}`}>{label}</Label>
      <Input id={`s-${k}`} type="number" value={String(v[k])} onChange={(e) => set(k, Number(e.target.value) as never)} aria-invalid={!!errors[k]} {...props} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <FieldError message={errors[k]} />
    </div>
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    start(async () => {
      const r = await reach(() => saveSettings(v));
      if (!r.ok) { setErrors(r.fieldErrors ?? {}); toast.error(r.error); return; }
      toast.success(r.message);
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-8">
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Business</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5"><Label htmlFor="s-name">Name</Label><Input id="s-name" value={v.businessName} onChange={(e) => set("businessName", e.target.value)} /><FieldError message={errors.businessName} /></div>
          <div className="space-y-1.5"><Label htmlFor="s-phone">Support phone</Label><Input id="s-phone" value={v.supportPhone} onChange={(e) => set("supportPhone", e.target.value)} /><FieldError message={errors.supportPhone} /></div>
          <div className="space-y-1.5"><Label htmlFor="s-email">Support email</Label><Input id="s-email" type="email" value={v.supportEmail} onChange={(e) => set("supportEmail", e.target.value)} /><FieldError message={errors.supportEmail} /></div>
        </div>
        <p className="text-xs text-muted-foreground">Shown on receipts and emails.</p>
        {v.businessUpiId !== undefined && <div className="space-y-1.5 border-t pt-4 sm:max-w-sm">
          <Label htmlFor="s-upi">Business UPI ID</Label>
          <Input id="s-upi" placeholder="name@bank" autoComplete="off" value={v.businessUpiId} onChange={(e) => set("businessUpiId", e.target.value)} aria-invalid={!!errors.businessUpiId} />
          <FieldError message={errors.businessUpiId} />
          <p className="text-xs text-muted-foreground">Customers pay the visit charge to this UPI ID. Without it they can&apos;t pay, so the Pro can&apos;t set off.</p>
        </div>}
      </section>

      <section className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Booking times</h2>
        <div>
          <Label>Working days</Label>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Working days">
            {DAYS.map((d, i) => {
              const day = i + 1;
              const on = v.workingDays.includes(day);
              return <button key={d} type="button" aria-pressed={on} onClick={() => set("workingDays", on ? v.workingDays.filter((x) => x !== day) : [...v.workingDays, day].sort())}
                className={cn("rounded-full border px-3 py-1 text-sm", on ? "border-primary bg-secondary font-medium" : "bg-card")}>{d}</button>;
            })}
          </div>
          <FieldError message={errors.workingDays} />
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="space-y-1.5"><Label htmlFor="s-start">Opens</Label><Input id="s-start" type="time" value={v.workStart.slice(0, 5)} onChange={(e) => set("workStart", e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="s-end">Closes</Label><Input id="s-end" type="time" value={v.workEnd.slice(0, 5)} onChange={(e) => set("workEnd", e.target.value)} /><FieldError message={errors.workEnd} /></div>
          <div className="space-y-1.5"><Label htmlFor="s-slot">Window length</Label><NativeSelect id="s-slot" value={v.slotMinutes} onChange={(e) => set("slotMinutes", Number(e.target.value))}>{SLOT_OPTIONS.map((m) => <option key={m} value={m}>{m} min</option>)}</NativeSelect></div>
          {num("maxBookingsPerSlot", "Jobs per window", "Across all Pros")}
          {num("bookingHorizonDays", "Book up to (days ahead)")}
          {num("travelBufferMinutes", "Travel gap (min)", "Kept free between two visits by one Pro")}
          {num("slotLeadMinutes", "Notice needed (min)", "A slot closes this long before it starts")}
        </div>
        <div className="flex items-center justify-between gap-3 border-t pt-4">
          <div><Label htmlFor="s-emg">Urgent requests</Label><p className="text-xs text-muted-foreground">For services that allow it. Your team is alerted at once. The urgent visit charge applies.</p></div>
          <Switch id="s-emg" checked={v.emergencyEnabled} onCheckedChange={(b) => set("emergencyEnabled", b)} />
        </div>
      </section>

      <section className="space-y-4 rounded-xl border bg-card p-5">
        <div><h2 className="font-semibold">Alerts for your team</h2><p className="mt-0.5 text-sm text-muted-foreground">Checked every 5 minutes. You hear about each problem once.</p></div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {num("unclaimedAlertMinutes", "Request not approved after (min)")}
          {num("lateAlertMinutes", "Pro not there after (min)", "Counted from the end of the visit window")}
          {num("overrunAlertMinutes", "Work running over by (min)", "On top of the usual time for that service")}
          {num("paymentAlertMinutes", "Visit charge not paid or not checked after (min)", "The customer gets a reminder too")}
          {num("unsettledAlertHours", "Refund, bill or completion code open after (hours)")}
        </div>
      </section>

      <section className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Pros</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {num("defaultRadiusKm", "Default travel radius (km)")}
          {num("maxRadiusKm", "Maximum travel radius (km)")}
        </div>
      </section>

      <Button type="submit" size="lg" loading={pending}>Save settings</Button>
    </form>
  );
}

export function HolidayForm() {
  const [day, setDay] = useState("");
  const [name, setName] = useState("");
  const { pending, run } = useAction();
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => addHoliday({ holidayOn: day, name }), { onSuccess: () => { setDay(""); setName(""); } }); }}>
      <div className="space-y-1.5"><Label htmlFor="h-day">Date</Label><Input id="h-day" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></div>
      <div className="space-y-1.5"><Label htmlFor="h-name">Name</Label><Input id="h-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
      <Button type="submit" variant="outline" loading={pending} disabled={!day || name.trim().length < 2}>Add holiday</Button>
    </form>
  );
}

export function RemoveHoliday({ day }: { day: string }) {
  const { pending, run } = useAction();
  return <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => removeHoliday(day))}>Remove</Button>;
}

export function RoleToggle({ userId, roleId, label, on, disabled }: { userId: string; roleId: string; label: string; on: boolean; disabled?: boolean }) {
  const { pending, run } = useAction();
  return <Switch aria-label={label} checked={on} disabled={disabled || pending} onCheckedChange={(b) => run(() => setStaffRole({ userId, roleId, on: b }))} />;
}

export function ActiveToggle({ userId, active, disabled }: { userId: string; active: boolean; disabled?: boolean }) {
  const { pending, run } = useAction();
  return <Button size="sm" variant="ghost" disabled={disabled} loading={pending} onClick={() => run(() => setStaffActive({ userId, active: !active }))}>{active ? "Remove access" : "Restore access"}</Button>;
}
