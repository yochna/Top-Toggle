"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Check, ChevronRight, Siren, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { fmtClock } from "@/lib/bookings";
import { createBooking, registerAttachments } from "@/lib/actions/bookings";
import { PhotoPicker } from "./photo-picker";
import { SlotPicker, type SlotRow } from "./slot-picker";
import { uploadBookingPhotos } from "./upload";

export type WizardSub = { id: string; name: string; description: string | null; isOther: boolean; price: string | null };
export type WizardCategory = {
  id: string;
  name: string;
  icon: string;
  description: string | null;
  requiresPhoto: boolean;
  allowUrgent: boolean;
  allowEmergency: boolean;
  price: string | null;
  subs: WizardSub[];
};
export type WizardFlat = { apartmentId: string; label: string };
export type WizardResident = { memberId: string; name: string; apartmentId: string };

type Step = "service" | "issue" | "when" | "review";

export function BookingWizard({
  categories,
  flats,
  slots,
  initialCategory,
  emergency,
  residents,
  doneBase,
}: {
  categories: WizardCategory[];
  flats: WizardFlat[];
  slots: SlotRow[];
  initialCategory?: string;
  emergency: { enabled: boolean; phone: string | null };
  /** When set, the office is booking on behalf of a resident. */
  residents?: WizardResident[];
  doneBase: string;
}) {
  const router = useRouter();
  const pre = categories.find((c) => c.id === initialCategory);
  const [step, setStep] = useState<Step>(pre ? "issue" : "service");
  const [catId, setCatId] = useState<string | null>(pre?.id ?? null);
  const [subId, setSubId] = useState<string | null>(null);
  const [desc, setDesc] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [priority, setPriority] = useState<"normal" | "urgent" | "emergency">("normal");
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [flat, setFlat] = useState<string>(flats.length === 1 ? flats[0].apartmentId : "");
  const [forMember, setForMember] = useState<string>("");
  const [pending, start] = useTransition();
  const [stage, setStage] = useState<string | null>(null);

  const cat = categories.find((c) => c.id === catId) ?? null;
  const sub = cat?.subs.find((s) => s.id === subId) ?? null;
  const priceText = sub?.price ?? cat?.price ?? null;
  const issueOk = !!cat && !!subId && desc.trim().length >= 5 && (!cat.requiresPhoto || photos.length > 0);
  const whenOk = priority === "emergency" || (!!date && !!slot);
  const office = !!residents;
  const flatResidents = residents?.filter((r) => r.apartmentId === flat) ?? [];

  const steps: Step[] = priority === "emergency" ? ["service", "issue", "review"] : ["service", "issue", "when", "review"];
  const idx = steps.indexOf(step);
  const back = () => (idx > 0 ? setStep(steps[idx - 1]) : router.back());

  function submit() {
    start(async () => {
      setStage("Submitting request…");
      const r = await createBooking({
        apartmentId: flat,
        categoryId: catId,
        subcategoryId: subId,
        description: desc,
        priority,
        date,
        slot,
        forMemberId: office ? forMember || null : null,
      });
      if (!r.ok) {
        setStage(null);
        toast.error(r.error);
        return;
      }
      const { id, societyId } = r.data!;
      if (photos.length) {
        setStage(`Uploading ${photos.length} photo${photos.length > 1 ? "s" : ""}…`);
        const up = await uploadBookingPhotos(societyId, id, photos);
        const reg = up.paths.length ? await registerAttachments(id, "issue", up.paths) : { ok: true as const };
        if (up.failed.length || !reg.ok) toast.warning("Your request was submitted, but some photos didn't upload. You can add them from the request page.");
      }
      toast.success(r.message);
      router.replace(`${doneBase}/${id}?new=1`);
      router.refresh();
    });
  }

  return (
    <div className="mx-auto max-w-xl pb-28">
      <div className="mb-5 flex items-center gap-3">
        <button type="button" onClick={back} className="rounded-full p-2 hover:bg-muted" aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <div className="flex flex-1 gap-1.5" aria-hidden>
          {steps.map((s, i) => <span key={s} className={cn("h-1.5 flex-1 rounded-full", i <= idx ? "bg-primary" : "bg-muted")} />)}
        </div>
      </div>

      {step === "service" && (
        <section>
          <h1 className="text-xl font-semibold">What needs fixing?</h1>
          <ul className="mt-4 grid grid-cols-2 gap-3">
            {categories.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    setCatId(c.id);
                    setSubId(null);
                    if (priority !== "normal" && !(priority === "urgent" ? c.allowUrgent : c.allowEmergency && emergency.enabled)) setPriority("normal");
                    setStep("issue");
                  }}
                  className={cn("flex w-full items-center gap-3 rounded-2xl border bg-card p-3.5 text-left shadow-card", catId === c.id && "border-primary")}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground"><Icon name={c.icon} className="h-5 w-5" /></span>
                  <span className="text-[15px] font-medium leading-tight">{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {step === "issue" && cat && (
        <section className="space-y-6">
          <div>
            <p className="text-sm text-muted-foreground">{cat.name}</p>
            <h1 className="text-xl font-semibold">What's the problem?</h1>
          </div>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Issue type">
            {cat.subs.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={subId === s.id}
                onClick={() => setSubId(s.id)}
                className={cn("rounded-full border px-3.5 py-2 text-sm", subId === s.id ? "border-primary bg-secondary font-medium text-secondary-foreground" : "bg-card")}
              >
                {s.name}
              </button>
            ))}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="desc">Describe it</Label>
            <Textarea id="desc" rows={4} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={sub?.description ?? "e.g. The bedroom fan makes a noise and runs slowly"} maxLength={2000} />
          </div>
          <div className="space-y-1.5">
            <Label>Photos</Label>
            <PhotoPicker files={photos} onChange={setPhotos} required={cat.requiresPhoto} />
          </div>
          {(cat.allowUrgent || (cat.allowEmergency && emergency.enabled)) && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">How soon?</legend>
              <div className="grid gap-2">
                {[
                  { v: "normal" as const, label: "Normal", hint: "Pick a convenient time", icon: Check, show: true },
                  { v: "urgent" as const, label: "Urgent", hint: "Earliest available slot, flagged to the office", icon: Zap, show: cat.allowUrgent },
                  { v: "emergency" as const, label: "Emergency", hint: "Water leak, sparks, no power — the office is alerted now", icon: Siren, show: cat.allowEmergency && emergency.enabled },
                ]
                  .filter((o) => o.show)
                  .map((o) => (
                    <label key={o.v} className={cn("flex cursor-pointer items-center gap-3 rounded-xl border bg-card px-3 py-2.5", priority === o.v && (o.v === "emergency" ? "border-red-400 bg-red-50" : "border-primary bg-secondary/60"))}>
                      <input type="radio" name="priority" className="sr-only" checked={priority === o.v} onChange={() => setPriority(o.v)} />
                      <o.icon className={cn("h-4 w-4", o.v === "emergency" ? "text-red-600" : "text-primary")} />
                      <span className="flex-1 text-sm"><span className="font-medium">{o.label}</span><span className="block text-xs text-muted-foreground">{o.hint}</span></span>
                    </label>
                  ))}
              </div>
              {priority === "emergency" && emergency.phone && (
                <p className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>For danger to life or property, also call <a className="font-semibold underline" href={`tel:${emergency.phone}`}>{emergency.phone}</a>.</span>
                </p>
              )}
            </fieldset>
          )}
        </section>
      )}

      {step === "when" && (
        <section className="space-y-4">
          <h1 className="text-xl font-semibold">When should the technician come?</h1>
          <SlotPicker slots={slots} date={date} slot={slot} onChange={(d, s) => { setDate(d); setSlot(s); }} />
        </section>
      )}

      {step === "review" && cat && (
        <section className="space-y-5">
          <h1 className="text-xl font-semibold">Check and submit</h1>
          {(flats.length > 1 || office) && (
            <div className="space-y-1.5">
              <Label htmlFor="flat">Flat</Label>
              <NativeSelect id="flat" value={flat} onChange={(e) => { setFlat(e.target.value); setForMember(""); }}>
                <option value="">Choose a flat…</option>
                {flats.map((f) => <option key={f.apartmentId} value={f.apartmentId}>{f.label}</option>)}
              </NativeSelect>
            </div>
          )}
          {office && flat && (
            <div className="space-y-1.5">
              <Label htmlFor="for">Resident</Label>
              <NativeSelect id="for" value={forMember} onChange={(e) => setForMember(e.target.value)}>
                <option value="">Choose who to notify…</option>
                {flatResidents.map((r) => <option key={r.memberId} value={r.memberId}>{r.name}</option>)}
              </NativeSelect>
              {!flatResidents.length && <p className="text-xs text-amber-700">Nobody in this flat has signed up yet, so the request can't be raised for them online.</p>}
            </div>
          )}
          <dl className="divide-y rounded-2xl border bg-card text-sm">
            {[
              ["Service", `${cat.name} · ${sub?.name ?? ""}`],
              ["Problem", desc],
              ["Photos", photos.length ? `${photos.length} attached` : "None"],
              ["When", priority === "emergency" ? "Emergency — as soon as possible" : `${date ? new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)) : ""}, ${slot ? fmtClock(slot) : ""}${priority === "urgent" ? " · Urgent" : ""}`],
              ["Price", priceText ?? "Quote after the technician inspects"],
            ].map(([k, v]) => (
              <div key={k} className="flex gap-4 px-4 py-3">
                <dt className="w-20 shrink-0 text-muted-foreground">{k}</dt>
                <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted-foreground">Final charges are confirmed by the technician's estimate. You approve any extra work before it starts. Payment is collected by the society office — there is no online payment yet.</p>
        </section>
      )}

      <div className="fixed inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-20 border-t bg-background/95 p-4 backdrop-blur">
        <div className="mx-auto max-w-xl">
          {step === "issue" && (
            <Button className="w-full" size="lg" disabled={!issueOk} onClick={() => setStep(priority === "emergency" ? "review" : "when")}>
              Continue <ChevronRight />
            </Button>
          )}
          {step === "when" && <Button className="w-full" size="lg" disabled={!whenOk} onClick={() => setStep("review")}>Continue <ChevronRight /></Button>}
          {step === "review" && (
            <Button className="w-full" size="lg" variant={priority === "emergency" ? "destructive" : "default"} loading={pending} disabled={!flat || (office && !forMember)} onClick={submit}>
              {pending ? stage ?? "Submitting…" : priority === "emergency" ? "Raise emergency request" : "Submit request"}
            </Button>
          )}
          {step === "issue" && !issueOk && cat && (
            <p className="mt-2 text-center text-xs text-muted-foreground">
              {!subId ? "Choose the issue type" : desc.trim().length < 5 ? "Add a short description" : cat.requiresPhoto && !photos.length ? "Add a photo" : ""}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
