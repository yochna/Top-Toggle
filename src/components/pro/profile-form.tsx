"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Crosshair } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { Icon } from "@/components/icons";
import { MapView, mapsConfigured, type MapPoint } from "@/components/map/map-view";
import { saveProProfile } from "@/lib/actions/pro";
import { cn } from "@/lib/utils";

export type ProFormValues = {
  fullName: string;
  phone: string;
  bio: string;
  experienceYears: number;
  skills: string[];
  baseArea: string;
  basePincode: string;
  baseLat: number | null;
  baseLng: number | null;
  radiusKm: number;
  servicePincodes: string;
  bankUpiId: string;
  bankAccountHolder: string;
  bankAccountNumber: string;
  bankIfsc: string;
};

export function ProProfileForm({
  initial,
  skills,
  maxRadiusKm,
  submitLabel,
  next,
}: {
  initial: ProFormValues;
  skills: { id: string; name: string; icon: string }[];
  maxRadiusKm: number;
  submitLabel: string;
  next: string;
}) {
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [locating, setLocating] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const set = <K extends keyof ProFormValues>(k: K, val: ProFormValues[K]) => setV((p) => ({ ...p, [k]: val }));
  const point: MapPoint | null = v.baseLat !== null && v.baseLng !== null ? { lat: v.baseLat, lng: v.baseLng } : null;

  function toggleSkill(id: string) {
    set("skills", v.skills.includes(id) ? v.skills.filter((s) => s !== id) : [...v.skills, id]);
  }

  function locate() {
    if (!("geolocation" in navigator)) return void toast.error("This device can't share its location. Use your pincode instead.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setV((p) => ({ ...p, baseLat: +pos.coords.latitude.toFixed(6), baseLng: +pos.coords.longitude.toFixed(6) }));
        toast.success("Base location set.");
      },
      () => {
        setLocating(false);
        toast.error("Couldn't get your location. You'll still get jobs by pincode.");
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    start(async () => {
      const r = await saveProProfile(v);
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        toast.error(r.error);
        return;
      }
      toast.success(r.message);
      router.push(next);
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-8" noValidate>
      <section className="space-y-4">
        <h2 className="text-lg font-bold">About you</h2>
        <div className="space-y-1.5">
          <Label htmlFor="pro-name">Full name, as on your ID</Label>
          <Input id="pro-name" autoComplete="name" value={v.fullName} onChange={(e) => set("fullName", e.target.value)} aria-invalid={!!errors.fullName} />
          <FieldError message={errors.fullName} />
        </div>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="pro-phone">Mobile number</Label>
            <Input id="pro-phone" inputMode="tel" autoComplete="tel" placeholder="98XXXXXXXX" value={v.phone} onChange={(e) => set("phone", e.target.value)} aria-invalid={!!errors.phone} />
            <FieldError message={errors.phone} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pro-exp">Years of work</Label>
            <Input id="pro-exp" type="number" min={0} max={60} value={v.experienceYears} onChange={(e) => set("experienceYears", Number(e.target.value))} aria-invalid={!!errors.experienceYears} />
          </div>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">Customers see your number only while you hold their job.</p>
        <div className="space-y-1.5">
          <Label htmlFor="pro-bio">A line about your work (optional)</Label>
          <Textarea id="pro-bio" rows={3} maxLength={600} placeholder="e.g. House wiring, inverters and fan repair. Bring my own tools." value={v.bio} onChange={(e) => set("bio", e.target.value)} />
          <FieldError message={errors.bio} />
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-bold">What you do</h2>
          <p className="text-sm text-muted-foreground">You&apos;ll see jobs only for these.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Skills">
          {skills.map((s) => {
            const on = v.skills.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleSkill(s.id)}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl border p-3 text-left text-sm font-medium transition-colors",
                  on ? "border-primary bg-secondary text-brand-deep" : "bg-card hover:border-primary/40",
                )}
              >
                <Icon name={s.icon} className="h-4 w-4 shrink-0" />
                <span className="flex-1">{s.name}</span>
                {on && <Check className="h-4 w-4 text-primary" aria-hidden />}
              </button>
            );
          })}
        </div>
        <FieldError message={errors.skills} />
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-bold">Where you work</h2>
          <p className="text-sm text-muted-foreground">
            You see a job if it&apos;s within your travel distance of your base, or in one of your pincodes.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="pro-pin">Base pincode</Label>
            <Input id="pro-pin" inputMode="numeric" maxLength={6} value={v.basePincode} onChange={(e) => set("basePincode", e.target.value.replace(/\D/g, ""))} aria-invalid={!!errors.basePincode} />
            <FieldError message={errors.basePincode} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pro-area">Area (optional)</Label>
            <Input id="pro-area" value={v.baseArea} onChange={(e) => set("baseArea", e.target.value)} />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">Base location {point ? <span className="font-normal text-muted-foreground">· set</span> : <span className="font-normal text-muted-foreground">· optional</span>}</span>
            <Button type="button" variant="outline" size="sm" onClick={locate} loading={locating}><Crosshair />Use my location</Button>
          </div>
          {mapsConfigured() ? (
            <MapView home={point} onPick={(p) => setV((x) => ({ ...x, baseLat: p.lat, baseLng: p.lng }))} className="h-52" />
          ) : (
            <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">
              The map isn&apos;t set up on this site yet. {point ? "Your location is saved." : "Without a location, you'll get jobs by pincode only."}
            </p>
          )}
          {!point && <p className="text-xs text-muted-foreground">Without a base location, distance matching is off and you see jobs by pincode only.</p>}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <Label htmlFor="pro-radius">How far will you travel?</Label>
            <span className="font-display text-lg font-bold tabular-nums">{v.radiusKm} km</span>
          </div>
          <input
            id="pro-radius"
            type="range"
            min={1}
            max={maxRadiusKm}
            step={1}
            value={v.radiusKm}
            onChange={(e) => set("radiusKm", Number(e.target.value))}
            className="w-full accent-[hsl(var(--primary))]"
          />
          <FieldError message={errors.radiusKm} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="pro-pins">Other pincodes you cover (optional)</Label>
          <Input id="pro-pins" inputMode="numeric" placeholder="e.g. 411029, 411052" value={v.servicePincodes} onChange={(e) => set("servicePincodes", e.target.value)} aria-invalid={!!errors.servicePincodes} />
          <FieldError message={errors.servicePincodes} />
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Where should we pay you?</h2>
          <p className="mt-1 text-sm text-muted-foreground">Add a UPI ID, or your bank details. Only you and authorised staff can see these. No photo ID is needed.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pro-upi">UPI ID (preferred)</Label>
          <Input id="pro-upi" placeholder="name@bank" autoComplete="off" value={v.bankUpiId} onChange={(e) => set("bankUpiId", e.target.value)} aria-invalid={!!errors.bankUpiId} />
          <FieldError message={errors.bankUpiId} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-3">
            <Label htmlFor="pro-holder">Account holder name</Label>
            <Input id="pro-holder" autoComplete="off" value={v.bankAccountHolder} onChange={(e) => set("bankAccountHolder", e.target.value)} aria-invalid={!!errors.bankAccountHolder} />
            <FieldError message={errors.bankAccountHolder} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pro-account">Account number</Label>
            <Input id="pro-account" inputMode="numeric" autoComplete="off" maxLength={18} value={v.bankAccountNumber} onChange={(e) => set("bankAccountNumber", e.target.value.replace(/\D/g, ""))} aria-invalid={!!errors.bankAccountNumber} />
            <FieldError message={errors.bankAccountNumber} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="pro-ifsc">IFSC</Label>
            <Input id="pro-ifsc" placeholder="ABCD0123456" maxLength={11} autoComplete="off" value={v.bankIfsc} onChange={(e) => set("bankIfsc", e.target.value.toUpperCase())} aria-invalid={!!errors.bankIfsc} />
            <FieldError message={errors.bankIfsc} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">UPI is enough. Fill the bank fields only if you want to be paid by bank transfer.</p>
      </section>

      <Button type="submit" size="lg" className="w-full" loading={pending}>{submitLabel}</Button>
    </form>
  );
}
