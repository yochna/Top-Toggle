"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Check, ChevronRight, MapPin, Plus, Siren, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { fmtClock } from "@/lib/bookings";
import { createBooking, registerAttachments } from "@/lib/actions/bookings";
import { PhotoPicker } from "./photo-picker";
import { SlotPicker, type SlotRow } from "./slot-picker";
import { uploadBookingPhotos } from "./upload";

import type { CatalogueCategory } from "@/lib/catalogue";

export type WizardCategory = CatalogueCategory;
export type WizardAddress = { id: string; label: string; summary: string; served: boolean; isDefault: boolean };

type Step = "service" | "issue" | "where" | "when" | "review";

export function BookingWizard({
  categories,
  addresses,
  slots,
  initialCategory,
  emergency,
}: {
  categories: WizardCategory[];
  addresses: WizardAddress[];
  slots: SlotRow[];
  initialCategory?: string;
  emergency: { enabled: boolean; phone: string | null };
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
  const firstServed = addresses.find((a) => a.isDefault && a.served) ?? addresses.find((a) => a.served);
  const [addressId, setAddressId] = useState<string>(firstServed?.id ?? "");
  const [pending, start] = useTransition();
  const [stage, setStage] = useState<string | null>(null);

  const cat = categories.find((c) => c.id === catId) ?? null;
  const sub = cat?.subs.find((s) => s.id === subId) ?? null;
  const priceText = sub?.price ?? cat?.price ?? null;
  const issueOk = !!cat && !!subId && desc.trim().length >= 5;
  const whenOk = priority === "emergency" || (!!date && !!slot);
  const address = addresses.find((a) => a.id === addressId) ?? null;
  const canEmergency = !!cat?.allowEmergency && emergency.enabled;

  const steps: Step[] = priority === "emergency" ? ["service", "issue", "where", "review"] : ["service", "issue", "where", "when", "review"];
  const idx = steps.indexOf(step);
  const back = () => (idx > 0 ? setStep(steps[idx - 1]) : router.back());

  function submit() {
    start(async () => {
      setStage("Posting your job…");
      const r = await createBooking({
        addressId,
        categoryId: catId,
        subcategoryId: subId,
        description: desc,
        priority,
        date,
        slot,
      });
      if (!r.ok) {
        setStage(null);
        toast.error(r.error);
        return;
      }
      const { id } = r.data!;
      if (photos.length) {
        setStage(`Uploading ${photos.length} photo${photos.length > 1 ? "s" : ""}…`);
        const up = await uploadBookingPhotos(id, photos);
        const reg = up.paths.length ? await registerAttachments(id, "issue", up.paths) : { ok: true as const };
        if (up.failed.length || !reg.ok) toast.warning("Your job was posted, but some photos didn't upload.");
      }
      toast.success(r.message);
      router.replace(`/app/jobs/${id}?new=1`);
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
          <h1 className="text-2xl font-bold">What needs fixing?</h1>
          <ul className="mt-4 grid grid-cols-2 gap-3">
            {categories.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    setCatId(c.id);
                    setSubId(null);
                    if (priority === "emergency" && !(c.allowEmergency && emergency.enabled)) setPriority("normal");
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
            <h1 className="text-2xl font-bold">What&apos;s the problem?</h1>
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
            <Textarea id="desc" rows={4} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. The bedroom fan hums but doesn't spin" maxLength={2000} />
          </div>
          <div className="space-y-1.5">
            <Label>Photos <span className="font-normal text-muted-foreground">(optional, helps the Pro come prepared)</span></Label>
            <PhotoPicker files={photos} onChange={setPhotos} />
          </div>
          {(

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">How soon?</legend>
              <div className="grid gap-2">
                {[
                  { v: "normal" as const, label: "Normal", hint: "Pick a convenient time", icon: Check, show: true },
                  { v: "urgent" as const, label: "Urgent", hint: "Shown to Pros as urgent. Pick the earliest slot that works.", icon: Zap, show: true },
                  { v: "emergency" as const, label: "Emergency", hint: "Leak, sparks, no power. Sent to Pros now and our team is alerted.", icon: Siren, show: canEmergency },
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

      {step === "where" && (
        <section className="space-y-4">
          <h1 className="text-2xl font-bold">Where should the Pro come?</h1>
          {addresses.length === 0 && <p className="text-sm text-muted-foreground">Add your address first. It&apos;s saved for next time.</p>}
          <ul className="space-y-2.5" role="radiogroup" aria-label="Address">
            {addresses.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={addressId === a.id}
                  disabled={!a.served}
                  onClick={() => setAddressId(a.id)}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-2xl border bg-card p-4 text-left transition-colors",
                    addressId === a.id && "border-primary bg-secondary/50",
                    !a.served && "cursor-not-allowed opacity-60",
                  )}
                >
                  <MapPin className={cn("mt-0.5 h-5 w-5 shrink-0", addressId === a.id ? "text-primary" : "text-muted-foreground")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{a.label}</span>
                    <span className="block text-sm text-muted-foreground">{a.summary}</span>
                    {!a.served && <span className="mt-1 block text-xs text-amber-700">We don&apos;t cover this pincode yet.</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Button asChild variant="outline" className="w-full">
            <Link href="/app/addresses/new?next=/app/book"><Plus />Add an address</Link>
          </Button>
        </section>
      )}

      {step === "when" && (
        <section className="space-y-4">
          <h1 className="text-2xl font-bold">When should the Pro come?</h1>
          <p className="text-sm text-muted-foreground">Pros see your preferred window. The one who takes the job commits to it.</p>
          <SlotPicker slots={slots} date={date} slot={slot} onChange={(d, s) => { setDate(d); setSlot(s); }} />
        </section>
      )}

      {step === "review" && cat && (
        <section className="space-y-5">
          <h1 className="text-2xl font-bold">Check and post</h1>
          <dl className="divide-y rounded-2xl border bg-card text-sm">
            {[
              ["Service", `${cat.name} · ${sub?.name ?? ""}`],
              ["Problem", desc],
              ["Photos", photos.length ? `${photos.length} attached` : "None"],
              ["Address", address ? `${address.label}: ${address.summary}` : "—"],
              ["When", priority === "emergency" ? "Emergency, as soon as possible" : `${date ? new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)) : ""}, ${slot ? fmtClock(slot) : ""}${priority === "urgent" ? " · Urgent" : ""}`],
              ["Price", priceText ?? "Priced after the Pro inspects"],
            ].map(([k, v]) => (
              <div key={k} className="flex gap-4 px-4 py-3">
                <dt className="w-20 shrink-0 text-muted-foreground">{k}</dt>
                <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs leading-relaxed text-muted-foreground">If the Pro needs parts or more work, they&apos;ll send an estimate and wait for your approval. You pay the Pro in cash or by UPI after the work. There is no online payment yet.</p>
        </section>
      )}

      <div className="fixed inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-20 border-t bg-background/95 p-4 backdrop-blur">
        <div className="mx-auto max-w-xl">
          {step === "issue" && (
            <Button className="w-full" size="lg" disabled={!issueOk} onClick={() => setStep("where")}>
              Continue <ChevronRight />
            </Button>
          )}
          {step === "where" && <Button className="w-full" size="lg" disabled={!address?.served} onClick={() => setStep(priority === "emergency" ? "review" : "when")}>Continue <ChevronRight /></Button>}
          {step === "when" && <Button className="w-full" size="lg" disabled={!whenOk} onClick={() => setStep("review")}>Continue <ChevronRight /></Button>}
          {step === "review" && (
            <Button className="w-full" size="lg" variant={priority === "emergency" ? "destructive" : "default"} loading={pending} disabled={!address?.served} onClick={submit}>
              {pending ? stage ?? "Posting…" : priority === "emergency" ? "Post emergency job" : "Post job"}
            </Button>
          )}
          {step === "issue" && !issueOk && cat && (
            <p className="mt-2 text-center text-xs text-muted-foreground">
              {!subId ? "Choose the issue type" : desc.trim().length < 5 ? "Add a short description" : ""}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
