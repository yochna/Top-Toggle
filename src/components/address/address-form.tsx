"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Crosshair, MapPin, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { MapView, mapsConfigured, type MapPoint } from "@/components/map/map-view";
import { checkPincode, saveAddress } from "@/lib/actions/bookings";

export type AddressValues = {
  id?: string | null;
  label: string;
  contactName: string;
  contactPhone: string;
  line1: string;
  line2: string;
  landmark: string;
  area: string;
  city: string;
  state: string;
  pincode: string;
  lat: number | null;
  lng: number | null;
  source: "gps" | "map" | "none";
  makeDefault: boolean;
};

const LABELS = ["Home", "Work", "Parents"];

export function AddressForm({ initial, next }: { initial: AddressValues; next?: string }) {
  const [v, setV] = useState<AddressValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [locating, setLocating] = useState(false);
  const [pinInfo, setPinInfo] = useState<{ served: boolean; area?: string; city?: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const set = <K extends keyof AddressValues>(k: K, val: AddressValues[K]) => setV((p) => ({ ...p, [k]: val }));
  const point: MapPoint | null = v.lat !== null && v.lng !== null ? { lat: v.lat, lng: v.lng } : null;

  function useMyLocation() {
    if (!("geolocation" in navigator)) return void toast.error("This device can't share its location. Pin it on the map instead.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setV((p) => ({ ...p, lat: +pos.coords.latitude.toFixed(6), lng: +pos.coords.longitude.toFixed(6), source: "gps" }));
        toast.success(pos.coords.accuracy > 100 ? `Location found (about ${Math.round(pos.coords.accuracy)} m). Drag the pin if it's off.` : "Location found.");
      },
      (err) => {
        setLocating(false);
        toast.error(err.code === err.PERMISSION_DENIED ? "Location permission was denied. Pin it on the map instead." : "Couldn't get your location. Pin it on the map instead.");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  }

  async function onPincodeBlur() {
    if (!/^[1-9][0-9]{5}$/.test(v.pincode)) return setPinInfo(null);
    const r = await checkPincode(v.pincode);
    if (r.ok && r.data) {
      setPinInfo(r.data);
      if (r.data.served) setV((p) => ({ ...p, area: p.area || r.data!.area || "", city: p.city || r.data!.city || "" }));
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    start(async () => {
      const r = await saveAddress(v);
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        toast.error(r.error);
        return;
      }
      toast.success(r.message);
      // Returning from the booking wizard must bring the saved address with it.
      if (next && r.data?.id) {
        const url = new URL(next, window.location.origin);
        url.searchParams.set("address", r.data.id);
        router.push(`${url.pathname}${url.search}`);
      } else {
        router.push(next || "/app/addresses");
      }
      router.refresh();
    });
  }

  const field = (k: keyof AddressValues, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`addr-${k}`}>{label}</Label>
      <Input id={`addr-${k}`} value={String(v[k] ?? "")} onChange={(e) => set(k, e.target.value as never)} aria-invalid={!!errors[k]} {...props} />
      <FieldError message={errors[k]} />
    </div>
  );

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold">Pin the location</h2>
          <Button type="button" variant="outline" size="sm" onClick={useMyLocation} loading={locating}>
            <Crosshair />Use my location
          </Button>
        </div>
        {mapsConfigured() ? (
          <>
            <MapView home={point} onPick={(p) => setV((s) => ({ ...s, lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6), source: s.source === "gps" ? "gps" : "map" }))} className="h-64 sm:h-72" />
            <p className="text-xs text-muted-foreground">
              {point ? "Drag the pin or tap the map to fine-tune. Pros use it to see how far you are." : "Tap the map where the Pro should come, or use your location."}
            </p>
          </>
        ) : (
          <p className="flex items-start gap-2 rounded-xl border border-dashed p-3 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              The map isn&apos;t set up on this site yet. {point ? "Your phone's location is saved with this address." : "Use your location, or just enter the pincode. Pros will match on pincode."}
            </span>
          </p>
        )}
        {point && (
          <button type="button" className="text-xs text-muted-foreground underline underline-offset-2" onClick={() => setV((p) => ({ ...p, lat: null, lng: null, source: "none" }))}>
            Remove pin
          </button>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="font-display text-lg font-semibold">Address</h2>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Save as">
          {LABELS.map((l) => (
            <button key={l} type="button" role="radio" aria-checked={v.label === l} onClick={() => set("label", l)}
              className={`rounded-full border px-3.5 py-1.5 text-sm ${v.label === l ? "border-primary bg-secondary font-medium text-secondary-foreground" : "bg-card"}`}>
              {l}
            </button>
          ))}
          {!LABELS.includes(v.label) && <span className="rounded-full border border-primary bg-secondary px-3.5 py-1.5 text-sm font-medium text-secondary-foreground">{v.label}</span>}
        </div>
        {field("line1", "House / flat, building, street", { autoComplete: "address-line1", placeholder: "e.g. B-402, Green Park, Paud Road" })}
        {field("line2", "More detail (optional)", { autoComplete: "address-line2" })}
        {field("landmark", "Landmark (optional)", { placeholder: "e.g. Opposite City Pride" })}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="addr-pincode">Pincode</Label>
            <Input id="addr-pincode" inputMode="numeric" maxLength={6} autoComplete="postal-code" value={v.pincode}
              onChange={(e) => { set("pincode", e.target.value.replace(/\D/g, "")); setPinInfo(null); }}
              onBlur={onPincodeBlur} aria-invalid={!!errors.pincode} aria-describedby="pin-status" />
            <FieldError message={errors.pincode} />
          </div>
          {field("area", "Area / locality", { autoComplete: "address-level3" })}
        </div>
        <p id="pin-status" aria-live="polite" className="-mt-2 min-h-5 text-xs">
          {pinInfo?.served && <span className="inline-flex items-center gap-1 text-brand-deep"><CheckCircle2 className="h-3.5 w-3.5" />We serve {pinInfo.area}, {pinInfo.city}.</span>}
          {pinInfo && !pinInfo.served && <span className="inline-flex items-center gap-1 text-amber-700"><XCircle className="h-3.5 w-3.5" />We don&apos;t cover this pincode yet. You can still save it.</span>}
        </p>
        <div className="grid grid-cols-2 gap-3">
          {field("city", "City", { autoComplete: "address-level2" })}
          {field("state", "State (optional)", { autoComplete: "address-level1" })}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-display text-lg font-semibold">Who should the Pro ask for?</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("contactName", "Name", { autoComplete: "name" })}
          {field("contactPhone", "Mobile number", { autoComplete: "tel", inputMode: "tel", placeholder: "98XXXXXXXX" })}
        </div>
        <p className="text-xs text-muted-foreground">Shared only with the Pro who takes your job, while it&apos;s active.</p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[#0E7A57]" checked={v.makeDefault} onChange={(e) => set("makeDefault", e.target.checked)} />
          Use this as my default address
        </label>
      </section>

      <Button type="submit" size="lg" className="w-full" loading={pending}>{v.id ? "Save changes" : "Save address"}</Button>
    </form>
  );
}
