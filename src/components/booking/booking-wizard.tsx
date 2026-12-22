"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Check, ChevronRight, MapPin, PenLine, Plus, Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ServiceArt } from "@/components/service-art";
import { cn } from "@/lib/utils";
import { fmtClock, inr } from "@/lib/bookings";
import { createBooking, registerAttachments } from "@/lib/actions/bookings";
import { PhotoPicker } from "./photo-picker";
import { SlotPicker, type SlotRow } from "./slot-picker";
import { uploadBookingPhotos } from "./upload";

import type { RepeatBooking } from "@/lib/book-link";
import type { CatalogueCategory } from "@/lib/catalogue";

export type WizardCategory = CatalogueCategory;
export type WizardAddress = { id: string; label: string; summary: string; served: boolean; isDefault: boolean; contactName: string; contactPhone: string };

type Step = "service" | "issue" | "where" | "when" | "review";
/** The database asks for the same minimum on a custom request. */
const MIN_CUSTOM = 10;

type Priority = "normal" | "urgent" | "emergency";

const ALL_STEPS: Step[] = ["service", "issue", "where", "when", "review"];
const DRAFT_KEY = "tt-booking-draft-v1";

type Draft = {
  step: Step;
  catId: string | null;
  subId: string | null;
  desc: string;
  customIssue: string;
  priority: Priority;
  date: string | null;
  slot: string | null;
  addressId: string;
  key: string;
};

export function BookingWizard({
  categories,
  addresses,
  slots,
  initialCategory,
  initialIssue,
  visitCharge,
  emergency,
  resumeStep,
  resumeAddressId,
  repeat,
}: {
  categories: WizardCategory[];
  addresses: WizardAddress[];
  slots: SlotRow[];
  initialCategory?: string;
  initialIssue?: string;
  /** Fixed amount, owed only once the Pro reaches the customer. */
  visitCharge: number;
  emergency: { enabled: boolean; phone: string | null };
  resumeStep?: string;
  resumeAddressId?: string;
  /** An earlier job to book again: its answers are filled in. */
  repeat?: RepeatBooking;
}) {
  const router = useRouter();
  const pre = categories.find((c) => c.id === (repeat?.categoryId ?? initialCategory));
  const firstServed = addresses.find((a) => a.isDefault && a.served) ?? addresses.find((a) => a.served);

  const [step, setStep] = useState<Step>(resumeStep && ALL_STEPS.includes(resumeStep as Step) ? (resumeStep as Step) : repeat ? repeat.step : pre ? "issue" : "service");
  const [catId, setCatId] = useState<string | null>(pre?.id ?? null);
  const [subId, setSubId] = useState<string | null>(pre?.subs.find((s) => s.id === (repeat ? repeat.issueId : initialIssue))?.id ?? null);
  const [custom, setCustom] = useState(false);
  const [key, setKey] = useState("");
  const [desc, setDesc] = useState("");
  const [customIssue, setCustomIssue] = useState(repeat?.customIssue ?? "");
  const [photos, setPhotos] = useState<File[]>([]);
  const [priority, setPriority] = useState<Priority>("normal");
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [addressId, setAddressId] = useState<string>(resumeAddressId ?? repeat?.addressId ?? firstServed?.id ?? "");
  const [choosing, setChoosing] = useState(false);
  const [pending, start] = useTransition();
  const [stage, setStage] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Restore what the customer typed if they left to add an address. A link that
  // names a service is a fresh choice, so an older draft must not override it.
  const [again] = useState(!!repeat);
  const fresh = (!!initialCategory || !!repeat) && !resumeStep;
  useEffect(() => {
    let savedKey = "";
    try {
      if (fresh) sessionStorage.removeItem(DRAFT_KEY);
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw) as Partial<Draft>;
        if (typeof d.key === "string") savedKey = d.key;
        if (d.catId && categories.some((c) => c.id === d.catId)) setCatId(d.catId);
        if (d.subId) setSubId(d.subId);
        if (typeof d.desc === "string") setDesc(d.desc);
        if (typeof d.customIssue === "string") setCustomIssue(d.customIssue);
        if (d.priority === "normal" || d.priority === "urgent" || d.priority === "emergency") setPriority(d.priority);
        if (typeof d.date === "string") setDate(d.date);
        if (typeof d.slot === "string") setSlot(d.slot);
        if (typeof d.addressId === "string") setAddressId(d.addressId);
        if (d.step && ALL_STEPS.includes(d.step)) setStep(d.step);
      }
    } catch {
      // A broken draft should never block booking.
    }
    if (resumeStep && ALL_STEPS.includes(resumeStep as Step)) setStep(resumeStep as Step);
    if (resumeAddressId) setAddressId(resumeAddressId);
    setKey(savedKey || crypto.randomUUID());
    // From here on a reload should bring the draft back, not start the link again.
    if (fresh) window.history.replaceState(null, "", "/app/book");
    setHydrated(true);
  }, [categories, resumeStep, resumeAddressId, fresh]);

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    const draft: Draft = { step, catId, subId, desc, customIssue, priority, date, slot, addressId, key };
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Private browsing can refuse storage; booking still works.
    }
  }, [hydrated, step, catId, subId, desc, customIssue, priority, date, slot, addressId, key]);

  const cat = categories.find((c) => c.id === catId) ?? null;
  const sub = cat?.subs.find((s) => s.id === subId) ?? null;
  const priceText = sub?.price ?? cat?.price ?? null;
  const issueOk = !!cat && !!sub && (sub.isOther ? customIssue.trim().length >= MIN_CUSTOM : true);
  const whenOk = priority === "emergency" || (!!date && !!slot);
  const address = addresses.find((a) => a.id === addressId) ?? null;
  // A saved step without a service (cleared draft, old link) would be a dead end.
  useEffect(() => {
    if (hydrated && !cat && step !== "service") setStep("service");
  }, [hydrated, cat, step]);
  const canEmergency = !!cat?.allowEmergency && emergency.enabled;

  const idx = ALL_STEPS.indexOf(step);
  const back = () => (idx > 0 ? setStep(ALL_STEPS[idx - 1]) : router.push("/app"));
  // Naming the issue is enough; the customer's own words are a bonus.
  const description = sub?.isOther ? customIssue.trim() : desc.trim().length >= 5 ? desc.trim() : `${cat?.name}: ${sub?.name}${desc.trim() ? `. ${desc.trim()}` : ""}`;

  function submit() {
    start(async () => {
      setStage("Sending your request…");
      const r = await createBooking({
        addressId,
        categoryId: catId,
        subcategoryId: subId,
        description,
        priority,
        date,
        slot,
        idempotencyKey: key,
        acceptedVisitFee: visitCharge,
      });
      if (!r.ok) {
        setStage(null);
        toast.error(r.error);
        // The charge or the slots may have changed since this page loaded.
        router.refresh();
        return;
      }
      const { id } = r.data!;
      if (photos.length) {
        setStage(`Uploading ${photos.length} photo${photos.length > 1 ? "s" : ""}…`);
        const up = await uploadBookingPhotos(id, photos);
        const reg = up.paths.length ? await registerAttachments(id, "issue", up.paths) : { ok: true as const };
        if (up.failed.length || !reg.ok) toast.warning("Your request was sent, but some photos didn't upload.");
      }
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        // ignore
      }
      toast.success(r.message);
      router.replace(`/app/jobs/${id}`);
      router.refresh();
    });
  }

  const nextUrl = `/app/book?step=where${addressId ? `&address=${encodeURIComponent(addressId)}` : ""}`;

  return (
    <div className="mx-auto max-w-xl pb-28">
      <div className="mb-5 flex items-center gap-3">
        <button type="button" onClick={back} className="rounded-full p-2 hover:bg-muted" aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <div className="flex flex-1 gap-1.5" aria-hidden>
          {ALL_STEPS.map((s, i) => <span key={s} className={cn("h-1.5 flex-1 rounded-full", i <= idx ? "bg-primary" : "bg-muted")} />)}
        </div>
        <p className="text-sm text-muted-foreground">Step {idx + 1} of {ALL_STEPS.length}</p>
      </div>

      {step === "service" && (
        <section className="animate-rise">
          <h1 className="font-display text-2xl font-bold">What needs repair?</h1>
          <ul className="mt-4 grid grid-cols-2 gap-3">
            {categories.map((c, i) => (
              <li key={c.id} className="animate-rise" style={{ animationDelay: `${i * 60}ms` }}>
                <button
                  type="button"
                  onClick={() => {
                    setCatId(c.id);
                    setSubId(null);
                    setCustomIssue("");
                    if (priority === "emergency" && !(c.allowEmergency && emergency.enabled)) setPriority("normal");
                    setStep("issue");
                  }}
                  className={cn("group h-full w-full overflow-hidden rounded-3xl border bg-card text-left transition hover:border-primary/40 hover:shadow-raised active:scale-[.98]", catId === c.id && "border-primary")}
                >
                  <ServiceArt icon={c.icon} className="h-28 sm:h-36" />
                  <span className="block px-4 py-3.5 text-lg font-bold leading-tight tracking-[-0.02em]">{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className={cn("mt-3 rounded-2xl border bg-card shadow-card", custom && "border-primary")}>
            <button type="button" aria-expanded={custom} onClick={() => setCustom((x) => !x)} className="flex w-full items-center gap-3 p-3.5 text-left">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-spark/25 text-amber-900"><PenLine className="h-5 w-5" aria-hidden /></span>
              <span><span className="block text-[15px] font-medium leading-tight">Something else</span><span className="block text-sm text-muted-foreground">Describe it in your own words</span></span>
            </button>
            {custom && (
              <div className="space-y-4 border-t p-4 animate-rise">
                <div className="space-y-1.5">
                  <Label htmlFor="custom-first">What do you need done?</Label>
                  <Textarea id="custom-first" rows={3} value={customIssue} onChange={(e) => setCustomIssue(e.target.value)} placeholder="e.g. Fix a curtain rail that has come off the wall" maxLength={500} />
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-medium" id="closest-trade">Who is closest to this kind of work?</p>
                  <div className="flex flex-wrap gap-2" role="group" aria-labelledby="closest-trade">
                    {categories.filter((c) => c.subs.some((s) => s.isOther)).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        disabled={customIssue.trim().length < MIN_CUSTOM}
                        onClick={() => {
                          setCatId(c.id);
                          setSubId(c.subs.find((s) => s.isOther)!.id);
                          if (priority === "emergency" && !(c.allowEmergency && emergency.enabled)) setPriority("normal");
                          setStep("issue");
                        }}
                        className="rounded-full border bg-background px-3.5 py-2 text-sm transition-colors hover:border-primary disabled:opacity-50"
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">{customIssue.trim().length < MIN_CUSTOM ? "Describe it first, then choose who should see it." : "Pros in that trade will see your request and quote after a visit."}</p>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {step === "issue" && cat && (
        <section className="space-y-6 animate-rise">
          <div>
            <p className="text-sm text-muted-foreground">{cat.name}</p>
            <h1 className="font-display text-2xl font-bold">What&apos;s the problem?</h1>
          </div>
          <div>
            <div className="divide-y overflow-hidden rounded-2xl border bg-card" role="radiogroup" aria-label="Issue type">
              {cat.subs.filter((s) => !sub || choosing || s.id === subId).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={subId === s.id}
                  onClick={() => { setSubId(s.id); setChoosing(false); if (!s.isOther) setCustomIssue(""); }}
                  className={cn("flex min-h-[3.25rem] w-full items-center gap-3 px-4 py-3 text-left", subId === s.id && "bg-secondary font-medium text-secondary-foreground")}
                >
                  <span className="flex-1">{s.name}</span>
                  {subId === s.id ? <Check className="h-5 w-5 text-primary" aria-hidden /> : <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />}
                </button>
              ))}
            </div>
            {sub && !choosing && <button type="button" onClick={() => setChoosing(true)} className="mt-1 px-1 py-2 text-sm font-medium text-brand-deep underline underline-offset-4">Choose a different problem</button>}
          </div>
          {sub?.isOther && (
            <div className="space-y-1.5 rounded-2xl border border-primary/30 bg-secondary/50 p-4 animate-rise">
              <Label htmlFor="custom-issue">Tell us what it is</Label>
              <Textarea id="custom-issue" rows={3} value={customIssue} onChange={(e) => setCustomIssue(e.target.value)} placeholder="e.g. The garden tap has snapped off at the wall" maxLength={500} />
              <p className="text-xs text-muted-foreground">There&apos;s no set price for this. The Pro looks at it, then sends an estimate. Nothing is added unless you approve it.</p>
            </div>
          )}
          {sub && !sub.isOther && <div className="space-y-1.5">
            <Label htmlFor="desc">Tell the Pro more <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Textarea id="desc" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. The bedroom fan hums but doesn't spin" maxLength={2000} />
          </div>}
          {sub && <div className="space-y-1.5">
            <Label>Add a photo <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <PhotoPicker files={photos} onChange={setPhotos} />
          </div>}
        </section>
      )}

      {step === "where" && (
        <section className="space-y-4 animate-rise">
          <h1 className="font-display text-2xl font-bold">Where should the Pro come?</h1>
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
                    <span className="block text-sm text-muted-foreground">{a.contactName} · {a.contactPhone}</span>
                    {!a.served && <span className="mt-1 block text-xs text-amber-700">We don&apos;t cover this pincode yet.</span>}
                  </span>
                </button>
                <Link href={`/app/addresses/${a.id}?next=${encodeURIComponent(`/app/book?step=where&address=${a.id}`)}`} className="ml-4 mt-1 inline-block text-xs text-muted-foreground underline underline-offset-4">Edit {a.label}</Link>
              </li>
            ))}
          </ul>
          <Button asChild size="lg" variant={addresses.length ? "outline" : "default"} className="w-full">
            <Link href={`/app/addresses/new?next=${encodeURIComponent(nextUrl)}`}><Plus />{addresses.length ? "Use a different address" : "Add your address"}</Link>
          </Button>
        </section>
      )}

      {step === "when" && (
        <section className="space-y-4 animate-rise">
          <div>
            <h1 className="font-display text-2xl font-bold">When should the Pro come?</h1>
            {again && cat && address && (
              <p className="mt-2 flex items-start justify-between gap-4 rounded-2xl bg-secondary px-4 py-3 text-sm">
                <span className="min-w-0"><span className="block font-semibold">{sub?.isOther ? customIssue : sub?.name}</span><span className="block text-muted-foreground">{address.summary}</span></span>
                <button type="button" onClick={() => setStep("issue")} className="shrink-0 font-medium text-brand-deep underline underline-offset-4">Change</button>
              </p>
            )}
          </div>
          {canEmergency && (
            <button type="button" role="checkbox" aria-checked={priority === "emergency"} onClick={() => setPriority(priority === "emergency" ? "normal" : "emergency")}
              className={cn("flex w-full items-center gap-3 rounded-2xl border p-4 text-left", priority === "emergency" ? "border-red-400 bg-red-50" : "bg-card")}>
              <Siren className="h-5 w-5 shrink-0 text-red-600" aria-hidden />
              <span className="flex-1"><span className="block font-medium">It&apos;s an emergency, come now</span><span className="block text-sm text-muted-foreground">Water leak, sparks or no power</span></span>
              {priority === "emergency" && <Check className="h-5 w-5 text-red-600" aria-hidden />}
            </button>
          )}
          {priority === "emergency" ? emergency.phone && (
            <p className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>For danger to life or property, also call <a className="font-semibold underline" href={`tel:${emergency.phone}`}>{emergency.phone}</a>.</span>
            </p>
          ) : (
            <>
              <SlotPicker slots={slots} date={date} slot={slot} onChange={(d, s) => { setDate(d); setSlot(s); }} />
              <label className="flex items-center gap-3 py-1 text-sm"><input type="checkbox" className="h-5 w-5 accent-[hsl(var(--primary))]" checked={priority === "urgent"} onChange={(e) => setPriority(e.target.checked ? "urgent" : "normal")} />Tell Pros it&apos;s urgent</label>
            </>
          )}
        </section>
      )}

      {step === "review" && cat && (
        <section className="space-y-5 animate-rise">
          <h1 className="font-display text-2xl font-bold">Check and send</h1>
          <dl className="divide-y rounded-2xl border bg-card text-sm">
            {[
              ["Problem", sub?.isOther ? `${cat.name}: ${customIssue.trim()}` : `${sub?.name ?? ""}${desc.trim() ? `\n${desc.trim()}` : ""}`],
              ...(photos.length ? [["Photos", `${photos.length} added`]] : []),
              ["Where", address ? `${address.summary}\n${address.contactPhone}` : "—"],
              ["When", priority === "emergency" ? "Emergency, as soon as possible" : `${date ? new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)) : ""}, ${slot ? fmtClock(slot) : ""}${priority === "urgent" ? " · Urgent" : ""}`],
            ].map(([k, v]) => (
              <div key={k} className="flex gap-4 px-4 py-3">
                <dt className="w-20 shrink-0 text-muted-foreground">{k}</dt>
                <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="rounded-2xl bg-secondary p-4">
            <h2 className="font-display text-lg font-bold">Nothing to pay now</h2>
            <dl className="mt-3 space-y-3 text-sm">
              {visitCharge > 0 && <div className="flex justify-between gap-4"><dt>When the Pro arrives<span className="block text-muted-foreground">Visit charge</span></dt><dd className="font-semibold tabular-nums">{inr(visitCharge)}</dd></div>}
              <div className="flex justify-between gap-4"><dt>When the work is done<span className="block text-muted-foreground">Extra work is added only if you approve it</span></dt><dd className="shrink-0 text-right font-semibold tabular-nums">{priceText ?? "Pro tells you first"}</dd></div>
            </dl>
          </div>
          {visitCharge > 0 && <p className="text-sm text-muted-foreground">By sending this request you agree to the {inr(visitCharge)} visit charge. Cancel before the Pro arrives and you owe nothing.</p>}
        </section>
      )}

      {step !== "service" && !(step === "where" && !addresses.length) && <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 backdrop-blur">
        <div className="mx-auto max-w-xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {step === "issue" && (
            <Button className="w-full" size="lg" disabled={!issueOk} onClick={() => setStep("where")}>
              Continue <ChevronRight />
            </Button>
          )}
          {step === "where" && <Button className="w-full" size="lg" disabled={!address?.served} onClick={() => setStep("when")}>Continue <ChevronRight /></Button>}
          {step === "when" && <Button className="w-full" size="lg" disabled={!whenOk} onClick={() => setStep("review")}>Continue <ChevronRight /></Button>}
          {step === "review" && (
            <Button className="w-full" size="lg" variant={priority === "emergency" ? "destructive" : "default"} loading={pending} disabled={!address?.served || !issueOk || !whenOk || !key} onClick={submit}>
              {pending ? stage ?? "Sending…" : priority === "emergency" ? "Send urgent request" : "Send request"}
            </Button>
          )}
          {step === "issue" && !issueOk && <p className="mt-2 text-center text-sm text-muted-foreground">{sub ? "Tell us what it is in a few words" : "Tap the problem you have"}</p>}
          {step === "when" && !whenOk && <p className="mt-2 text-center text-sm text-muted-foreground">Tap a time</p>}
        </div>
      </div>}
    </div>
  );
}
