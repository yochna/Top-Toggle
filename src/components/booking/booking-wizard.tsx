"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, CalendarDays, Check, ChevronRight, MapPin, MessageCircleQuestion, PenLine, Plus, RefreshCw, Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/misc";
import { VoiceTextarea } from "@/components/ui/voice-textarea";
import { ServiceArt } from "@/components/service-art";
import { openHelp } from "@/components/help/help-chat";
import { setHelpContext } from "@/lib/help/context";
import { reach } from "@/lib/reach";
import { cn } from "@/lib/utils";
import { fmtSlot, inr, MIN_DESCRIPTION, PHOTO_DAYS, slotLength } from "@/lib/bookings";
import { createBooking, getSlots, mayAutoApprove } from "@/lib/actions/bookings";
import { BookingPhotos, type SavedPhoto } from "./photo-picker";
import { SlotPicker, type SlotRow } from "./slot-picker";
import { TrustNote } from "./trust-note";

import type { RepeatBooking } from "@/lib/book-link";
import type { CatalogueCategory } from "@/lib/catalogue";
import type { VisitCharges } from "@/lib/visit-fee";

export type WizardCategory = CatalogueCategory;
export type WizardAddress = {
  id: string; label: string; summary: string; served: boolean; isDefault: boolean; contactName: string; contactPhone: string;
  /** Has a flat number and a building, which every booking needs. */
  complete: boolean; societyId: string | null; societyName: string | null;
};

type Step = "service" | "issue" | "where" | "when" | "review";
const ALL_STEPS: Step[] = ["service", "issue", "where", "when", "review"];
const DRAFT_KEY = "tt-booking-draft-v2";
/** Each step is an entry in the browser's history, so the phone's Back button goes one step back. */
type StepEntry = { ttStep?: Step; ttDepth?: number } | null;
const entry = () => window.history.state as StepEntry;

type Draft = {
  step: Step; catId: string | null; subId: string | null; desc: string; photos: SavedPhoto[]; urgent: boolean | null;
  date: string | null; slot: string | null; addressId: string; key: string;
};

const dayText = (d: string) => new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

export function BookingWizard({ categories, addresses, today, initialCategory, initialIssue, charges, urgentEnabled, resumeStep, resumeAddressId, repeat, rateFirst }: {
  categories: WizardCategory[];
  addresses: WizardAddress[];
  /** Today where the business is, not where the phone thinks it is. */
  today: string;
  initialCategory?: string;
  initialIssue?: string;
  /** Fixed amounts, from the database. */
  charges: VisitCharges;
  /** The finished visit this customer hasn't rated yet. They can still book. */
  rateFirst?: string;
  urgentEnabled: boolean;
  resumeStep?: string;
  resumeAddressId?: string;
  /** An earlier job to book again: its answers are filled in. */
  repeat?: RepeatBooking;
}) {
  const router = useRouter();
  const pre = categories.find((c) => c.id === (repeat?.categoryId ?? initialCategory));
  const usable = (a: WizardAddress) => a.served && a.complete;
  const firstServed = addresses.find((a) => a.isDefault && usable(a)) ?? addresses.find(usable);

  const [step, setStep] = useState<Step>(resumeStep && ALL_STEPS.includes(resumeStep as Step) ? (resumeStep as Step) : pre ? "issue" : "service");
  const [catId, setCatId] = useState<string | null>(pre?.id ?? null);
  const [subId, setSubId] = useState<string | null>(pre?.subs.find((s) => s.id === (repeat ? repeat.issueId : initialIssue))?.id ?? null);
  const [custom, setCustom] = useState(false);
  const [key, setKey] = useState("");
  const [desc, setDesc] = useState(repeat?.description ?? "");
  const [photos, setPhotos] = useState<SavedPhoto[]>([]);
  const [urgent, setUrgent] = useState<boolean | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [addressId, setAddressId] = useState<string>(resumeAddressId ?? repeat?.addressId ?? firstServed?.id ?? "");
  const [choosing, setChoosing] = useState(false);
  const [pending, start] = useTransition();
  const [hydrated, setHydrated] = useState(false);
  const [slots, setSlots] = useState<SlotRow[] | null>(null);
  const [slotError, setSlotError] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);

  // Restore what the customer typed if they left to add an address. A link that
  // names a service is a fresh choice, so an older draft must not override it.
  const fresh = (!!initialCategory || !!repeat) && !resumeStep;
  const leaving = useRef(false);
  useEffect(() => {
    let savedKey = "";
    // Already open here: the page was refreshed, or the customer came back to it. The
    // steps already in the browser's history stay as they are.
    const again = !!entry()?.ttStep;
    try {
      if (fresh) sessionStorage.removeItem(DRAFT_KEY);
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw) as Partial<Draft>;
        if (typeof d.key === "string") savedKey = d.key;
        if (d.catId && categories.some((c) => c.id === d.catId)) setCatId(d.catId);
        if (d.subId) setSubId(d.subId);
        if (typeof d.desc === "string") setDesc(d.desc);
        // Photos live in this booking's folder, so they only make sense with its key.
        if (savedKey && Array.isArray(d.photos)) setPhotos(d.photos.filter((p) => typeof p?.path === "string" && p.path.startsWith(`${savedKey}/`)));
        if (typeof d.urgent === "boolean") setUrgent(d.urgent);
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
    if (!again) window.history.replaceState({ ttStep: "service", ttDepth: 0 }, "", fresh ? "/app/book" : undefined);
    setHydrated(true);
  }, [categories, resumeStep, resumeAddressId, fresh]);

  useEffect(() => {
    if (!hydrated) return;
    const draft: Draft = { step, catId, subId, desc, photos, urgent, date, slot, addressId, key };
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Private browsing can refuse storage; booking still works.
    }
  }, [hydrated, step, catId, subId, desc, photos, urgent, date, slot, addressId, key]);

  const cat = categories.find((c) => c.id === catId) ?? null;
  const sub = cat?.subs.find((s) => s.id === subId) ?? null;
  const address = addresses.find((a) => a.id === addressId) ?? null;
  const canUrgent = !!cat?.allowEmergency && urgentEnabled;
  const isUrgent = canUrgent && urgent === true;
  // Without an urgent option there is nothing to choose.
  const speedChosen = !canUrgent || urgent !== null;
  const charge = isUrgent ? charges.urgent : charges.standard;
  const priceText = sub?.price ?? cat?.price ?? null;

  const descOk = desc.trim().length >= MIN_DESCRIPTION;
  const addressOk = !!address && usable(address);
  const slotFree = !!date && !!slot && (!slots || slots.some((s) => s.day === date && s.slot === slot && s.available));
  const whenOk = speedChosen && (isUrgent || slotFree);
  const when = isUrgent ? "Urgent, as soon as possible" : date && slot ? `${dayText(date)}, ${fmtSlot(slot, slots ? slotLength(slots) : 60)}` : null;

  // What still stops the customer from going on, in the order they see it.
  const missing = useMemo(() => {
    if (step === "issue") return [!sub && "Choose the problem", !descOk && `Describe the problem (at least ${MIN_DESCRIPTION} characters)`, !photos.length && "Add at least one photo"].filter((x): x is string => !!x);
    if (step === "where") return addressOk ? [] : [address && !address.complete ? "Add your flat and building to this address" : "Choose an address we cover"];
    if (step === "when") return [!speedChosen && "Choose standard or urgent", speedChosen && !whenOk && "Choose a time"].filter((x): x is string => !!x);
    return [];
  }, [step, sub, descOk, photos.length, address, addressOk, speedChosen, whenOk]);

  // A saved step without a service (cleared draft, old link) would be a dead end.
  useEffect(() => {
    if (hydrated && !cat && step !== "service") setStep("service");
  }, [hydrated, cat, step]);

  // Times depend on the service, the place and who is free there, so they are read when needed.
  const societyId = address?.societyId ?? null;
  const loadSlots = useCallback(async () => {
    if (!catId || !addressId) return;
    setSlotError(null);
    const r = await reach(() => getSlots(today, 14, { categoryId: catId, addressId, societyId }));
    if (r.ok) setSlots(r.data ?? []);
    else setSlotError(r.error);
  }, [catId, addressId, societyId, today]);
  useEffect(() => { setSlots(null); }, [catId, addressId]);
  useEffect(() => {
    setAuto(false);
    if (step !== "review" || !subId || isUrgent) return;
    let on = true;
    void mayAutoApprove(subId, desc.trim()).then((ok) => { if (on) setAuto(ok); }, () => undefined);
    return () => { on = false; };
  }, [step, subId, desc, isUrgent]);
  const onTimes = hydrated && (step === "when" || step === "review");
  useEffect(() => { if (onTimes) void loadSlots(); }, [onTimes, loadSlots]);

  // The help chat answers about this screen. Nothing here says who or where the customer is.
  useEffect(() => {
    setHelpContext({
      screen: "booking", step, service: cat?.name ?? null, issue: sub?.name ?? null, description: desc.trim().slice(0, 500) || null, photos: photos.length,
      urgent: isUrgent, urgentAvailable: canUrgent, when, missing,
    });
  }, [step, cat, sub, desc, photos.length, isUrgent, canUrgent, when, missing]);
  useEffect(() => () => setHelpContext(null), []);

  const idx = ALL_STEPS.indexOf(step);
  // A step comes in from the side you are going to.
  const [shown, setShown] = useState({ idx, slide: "animate-rise" });
  if (shown.idx !== idx) setShown({ idx, slide: idx > shown.idx ? "animate-step-next" : "animate-step-back" });
  const slide = shown.slide;
  // The entry says which step it shows.
  useEffect(() => { if (hydrated && !leaving.current && entry()?.ttStep !== step) window.history.replaceState({ ttStep: step, ttDepth: entry()?.ttDepth ?? 0 }, ""); }, [hydrated, step]);
  useEffect(() => {
    const on = (e: PopStateEvent) => {
      const s = (e.state as StepEntry)?.ttStep;
      if (s && !leaving.current) { setStep(s); window.scrollTo({ top: 0 }); }
    };
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  const go = (s: Step) => {
    window.history.pushState({ ttStep: s, ttDepth: (entry()?.ttDepth ?? 0) + 1 }, "");
    setStep(s);
    window.scrollTo({ top: 0 });
  };
  const back = () => {
    if (idx === 0) router.push("/app");
    else if (entry()?.ttDepth) window.history.back();
    else { setStep(ALL_STEPS[idx - 1]); window.scrollTo({ top: 0 }); }
  };
  function choose(c: WizardCategory, issue: string | null) {
    setCatId(c.id);
    setSubId(issue);
    setChoosing(false);
    if (!(c.allowEmergency && urgentEnabled)) setUrgent(null);
    go("issue");
  }

  function submit() {
    start(async () => {
      const r = await reach(() => createBooking({
        addressId, categoryId: catId, subcategoryId: subId, description: desc, priority: isUrgent ? "emergency" : "normal",
        date: isUrgent ? null : date, slot: isUrgent ? null : slot, idempotencyKey: key, acceptedVisitFee: charge, photos: photos.map((p) => p.path), societyId,
      }));
      if (!r.ok) {
        toast.error(Object.values(r.fieldErrors ?? {})[0] ?? r.error);
        if ("offline" in r) return; // sending again uses the same key, so it can't book twice
        // The charge or the free times may have changed since this page loaded.
        router.refresh();
        void loadSlots();
        return;
      }
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        // ignore
      }
      toast.success(r.message);
      const show = () => { router.replace(`/app/jobs/${r.data!.id}`); router.refresh(); };
      // Take this form's steps out of the history, so Back doesn't walk through a sent form.
      leaving.current = true;
      const depth = entry()?.ttDepth ?? 0;
      if (!depth) return show();
      window.addEventListener("popstate", () => setTimeout(show), { once: true });
      window.history.go(-depth);
    });
  }

  const nextUrl = `/app/book?step=where${addressId ? `&address=${encodeURIComponent(addressId)}` : ""}`;
  const speed = (on: boolean, title: string, amount: number, text: string) => {
    const picked = urgent === on;
    return (
      <button type="button" role="radio" aria-checked={picked} onClick={() => setUrgent(on)}
        className={cn("flex w-full items-start gap-3 rounded-2xl border-2 bg-card p-4 text-left transition-colors", picked ? (on ? "border-red-500 bg-red-50" : "border-primary bg-secondary/60") : "border-border hover:border-primary/40")}>
        {on ? <Siren className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden /> : <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />}
        <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span><span className="block text-sm text-muted-foreground">{text}</span></span>
        <span className="shrink-0 text-right"><span className="block font-display text-lg font-bold tabular-nums">{inr(amount)}</span><span className="block text-xs text-muted-foreground">visit charge</span></span>
      </button>
    );
  };

  return (
    <div className="mx-auto max-w-xl pb-36">
      <div className="mb-5 flex items-center gap-3">
        <button type="button" onClick={back} className="-ml-2 rounded-full p-2.5 hover:bg-muted" aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <div className="min-w-0 flex-1">
          <div className="flex gap-1.5" aria-hidden>{ALL_STEPS.map((s, i) => <span key={s} className="h-1.5 flex-1 overflow-hidden rounded-full bg-border"><span className={cn("block h-full origin-left rounded-full bg-primary transition-transform duration-500 ease-[cubic-bezier(.16,1,.3,1)]", i <= idx ? "scale-x-100" : "scale-x-0")} /></span>)}</div>
          <p className="mt-1.5 text-xs text-muted-foreground">Step {idx + 1} of {ALL_STEPS.length}</p>
        </div>
        <button type="button" onClick={openHelp} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border bg-card px-3.5 text-sm font-semibold text-brand-deep hover:border-primary"><MessageCircleQuestion className="h-4 w-4" aria-hidden />Help</button>
      </div>

      {step === "service" && (
        <section className={slide}>
          <h1 className="font-display text-2xl font-bold">What needs repair?</h1>
          <ul className="mt-4 grid grid-cols-2 gap-3">
            {categories.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => choose(c, catId === c.id ? subId : null)}
                  className={cn("group h-full w-full overflow-hidden rounded-3xl border bg-card text-left transition hover:border-primary/40 hover:shadow-raised active:scale-[.98]", catId === c.id && "border-primary")}>
                  <ServiceArt icon={c.icon} className="h-28 sm:h-36" />
                  <span className="block px-4 py-3.5 text-lg font-bold leading-tight tracking-[-0.02em]">{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className={cn("mt-3 rounded-2xl border bg-card", custom && "border-primary")}>
            <button type="button" aria-expanded={custom} onClick={() => setCustom((x) => !x)} className="flex w-full items-center gap-3 p-3.5 text-left">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-spark/25 text-amber-900"><PenLine className="h-5 w-5" aria-hidden /></span>
              <span><span className="block text-[15px] font-medium leading-tight">Something else</span><span className="block text-sm text-muted-foreground">Describe it in your own words</span></span>
            </button>
            {custom && (
              <div className="space-y-2 border-t p-4 animate-rise">
                <p className="text-sm font-medium" id="closest-trade">Who is closest to this kind of work?</p>
                <div className="flex flex-wrap gap-2" role="group" aria-labelledby="closest-trade">
                  {categories.filter((c) => c.subs.some((s) => s.isOther)).map((c) => (
                    <button key={c.id} type="button" onClick={() => choose(c, c.subs.find((s) => s.isOther)!.id)} className="min-h-11 rounded-full border bg-background px-4 text-sm transition-colors hover:border-primary">{c.name}</button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">You describe the work on the next step. The Pro sends an estimate after looking at it.</p>
              </div>
            )}
          </div>
        </section>
      )}

      {step === "issue" && cat && (
        <section className={cn("space-y-7", slide)}>
          <div>
            <p className="text-sm text-muted-foreground">{cat.name}</p>
            <h1 className="font-display text-2xl font-bold">What&apos;s the problem?</h1>
          </div>
          <div>
            <div className="divide-y overflow-hidden rounded-2xl border bg-card" role="radiogroup" aria-label="Problem">
              {cat.subs.filter((s) => !sub || choosing || s.id === subId).map((s) => (
                <button key={s.id} type="button" role="radio" aria-checked={subId === s.id} onClick={() => { setSubId(s.id); setChoosing(false); }}
                  className={cn("flex min-h-[3.25rem] w-full items-center gap-3 px-4 py-3 text-left", subId === s.id && "bg-secondary font-medium text-secondary-foreground")}>
                  <span className="flex-1">{s.name}</span>
                  {subId === s.id ? <Check className="h-5 w-5 text-primary" aria-hidden /> : <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />}
                </button>
              ))}
            </div>
            {sub && !choosing && <button type="button" onClick={() => setChoosing(true)} className="mt-1 min-h-10 px-1 text-sm font-medium text-brand-deep underline underline-offset-4">Choose a different problem</button>}
          </div>
          {sub && <div className="space-y-2">
            <div>
              <Label htmlFor="desc" className="text-base font-semibold">Describe what is happening</Label>
              <p id="desc-help" className="text-sm text-muted-foreground">So our team sends the right Pro with the right parts.</p>
            </div>
            <VoiceTextarea id="desc" rows={4} value={desc} onValue={setDesc} aria-describedby="desc-help" required placeholder={sub.isOther ? "e.g. The curtain rail came off the bedroom wall" : "e.g. The bedroom fan hums but doesn't spin"} maxLength={2000} />
          </div>}
          {sub && <div className="space-y-2">
            <div>
              <p className="text-base font-semibold">Add a photo of the problem</p>
              <p className="text-sm text-muted-foreground">A photo tells your Pro more than words: the part, its size and the damage. They can bring the right tools the first time.</p>
            </div>
            <BookingPhotos folder={key} photos={photos} onChange={setPhotos} />
            <p className="text-sm text-muted-foreground" role="status">{photos.length === 0 ? "Start with one close to the problem." : photos.length === 1 ? "Good. One more from further back shows where it is." : "Great, that gives your Pro a clear picture."}</p>
            <p className="text-xs text-muted-foreground">Only our team and your Pro see these. We delete them {PHOTO_DAYS} days after the job is over.</p>
          </div>}
        </section>
      )}

      {step === "where" && (
        <section className={cn("space-y-4", slide)}>
          <h1 className="font-display text-2xl font-bold">Where should the Pro come?</h1>
          {addresses.length === 0 && <p className="text-sm text-muted-foreground">Add your address first. It&apos;s saved for next time.</p>}
          <ul className="space-y-2.5" role="radiogroup" aria-label="Address">
            {addresses.map((a) => {
              const on = addressId === a.id;
              const edit = `/app/addresses/${a.id}?next=${encodeURIComponent(`/app/book?step=where&address=${a.id}`)}`;
              return (
                <li key={a.id} className={cn("rounded-2xl border bg-card", on && usable(a) && "border-primary bg-secondary/50")}>
                  <button type="button" role="radio" aria-checked={on} disabled={!usable(a)} onClick={() => setAddressId(a.id)} className={cn("flex w-full items-start gap-3 p-4 pb-1 text-left", !usable(a) && "cursor-not-allowed")}>
                    <MapPin className={cn("mt-0.5 h-5 w-5 shrink-0", on && usable(a) ? "text-primary" : "text-muted-foreground")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{a.label}</span>
                      <span className="block text-sm text-muted-foreground">{a.summary}</span>
                      {a.societyName && <span className="block text-sm text-muted-foreground">Society: {a.societyName}</span>}
                      <span className="block text-sm text-muted-foreground">{a.contactName}, {a.contactPhone}</span>
                      {!a.served ? <span className="mt-1 block text-sm font-medium text-amber-800">We don&apos;t cover this pincode yet.</span>
                        : !a.complete && <span className="mt-1 block text-sm font-medium text-amber-800">Add your flat number and building to use this address.</span>}
                    </span>
                  </button>
                  <Link href={edit} className="ml-12 inline-flex min-h-10 items-center text-sm font-medium text-brand-deep underline underline-offset-4">{a.served && !a.complete ? "Complete this address" : `Edit ${a.label}`}</Link>
                </li>
              );
            })}
          </ul>
          {address && usable(address) && <TrustNote society={address.societyName} />}
          <Button asChild size="lg" variant={addresses.length ? "outline" : "default"} className="w-full">
            <Link href={`/app/addresses/new?next=${encodeURIComponent(nextUrl)}`}><Plus />{addresses.length ? "Use a different address" : "Add your address"}</Link>
          </Button>
        </section>
      )}

      {step === "when" && (
        <section className={cn("space-y-5", slide)}>
          <h1 className="font-display text-2xl font-bold">When should the Pro come?</h1>
          {canUrgent && (
            <div className="space-y-2.5" role="radiogroup" aria-label="Kind of visit">
              {speed(false, "Standard visit", charges.standard, "You choose the day and time.")}
              {speed(true, "Urgent visit", charges.urgent, "We look for a Pro right away. For leaks, sparks or no power.")}
            </div>
          )}
          {isUrgent ? (
            <div className="space-y-3 text-sm">
              <p>The urgent charge is {inr(charges.urgent)}. It replaces the {inr(charges.standard)} standard charge, so you pay one or the other, never both. We can&apos;t promise an exact arrival time.</p>
              <p className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-red-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>If anyone is in danger, call <a className="font-semibold underline" href="tel:112">112</a> first.</span></p>
            </div>
          ) : speedChosen && (slotError ? (
            <div className="rounded-2xl border p-5 text-center text-sm"><p>{slotError}</p><Button variant="outline" size="sm" className="mt-3" onClick={() => void loadSlots()}><RefreshCw />Try again</Button></div>
          ) : slots ? (
            <>
              <SlotPicker slots={slots} date={date} slot={slot} onChange={(d, s) => { setDate(d); setSlot(s); }} />
              <p className="text-xs text-muted-foreground">Times your area&apos;s Pros can still make, with travel time between jobs.</p>
            </>
          ) : (
            <div className="space-y-3" aria-busy="true" aria-label="Loading free times"><Skeleton className="h-14 w-full" /><div className="grid grid-cols-2 gap-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12" />)}</div></div>
          ))}
        </section>
      )}

      {step === "review" && cat && (
        <section className={cn("space-y-6", slide)}>
          <h1 className="font-display text-2xl font-bold">Check and send</h1>
          <dl className="divide-y rounded-2xl border bg-card text-sm">
            {([
              ["Problem", `${cat.name}: ${sub?.name ?? ""}\n${desc.trim()}`, "issue"],
              ["Photos", <span key="p" className="flex flex-wrap gap-1.5">{photos.map((p, i) => p.thumb
                // eslint-disable-next-line @next/next/no-img-element
                ? <img key={p.path} src={p.thumb} alt={`Photo ${i + 1}`} className="h-12 w-12 rounded-lg object-cover" /> : <span key={p.path} className="flex h-12 w-12 items-center justify-center rounded-lg bg-muted text-xs">{i + 1}</span>)}</span>, "issue"],
              ["Where", address ? `${address.summary}\n${address.contactName}, ${address.contactPhone}` : "", "where"],
              ["When", when ?? "", "when"],
            ] as [string, React.ReactNode, Step][]).map(([k, v, s]) => (
              <div key={k} className="flex gap-3 px-4 py-3">
                <dt className="w-16 shrink-0 text-muted-foreground">{k}</dt>
                <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words">{v}</dd>
                <button type="button" onClick={() => go(s)} className="-my-2 shrink-0 self-start py-2 font-medium text-brand-deep underline underline-offset-4" aria-label={`Change ${k.toLowerCase()}`}>Change</button>
              </div>
            ))}
          </dl>
          {!whenOk && <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">That time was just taken. <button type="button" onClick={() => go("when")} className="font-semibold underline">Choose another time</button></p>}

          <TrustNote society={address?.societyName ?? null} stage="waiting" />

          <div className="rounded-2xl bg-secondary p-5">
            <h2 className="font-display text-lg font-bold">Nothing to pay now</h2>
            <ol className="mt-4 space-y-4 text-sm">
              {([
                auto ? ["Approved straight away if a Pro is free", "A society-approved Pro gets this job at once. To cancel after that, you ask us. If nobody is free, our team looks at it and nothing is confirmed yet."]
                : ["Our team approves or rejects your request", "Once approved, it goes to a society-approved Pro who is free. If nobody is free, we tell you and nothing is confirmed."],
                charge > 0 ? [`You pay the ${inr(charge)} ${isUrgent ? "urgent" : "visit"} charge by UPI`, `Only after ${auto ? "it is approved" : "we approve"}. Your Pro sets off once the payment is confirmed.`] : null,
                ["Your Pro looks at the problem", priceText ? `Listed price: ${priceText}. Extra work needs your approval first.` : "You get an estimate and decide before any work starts."],
              ].filter(Boolean) as [string, string][]).map(([t, d], i) => (
                <li key={t} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">{i + 1}</span><span><span className="block font-semibold">{t}</span><span className="block text-muted-foreground">{d}</span></span></li>
              ))}
            </ol>
          </div>
          {rateFirst && (
            <div className="rounded-2xl border p-4 text-sm">
              <p className="font-semibold">Your last visit isn&apos;t rated yet</p>
              <p className="mt-1 text-muted-foreground">You can send this now. Before the visit is confirmed we need your rating for {rateFirst}. We&apos;ll ask you on the next page, and it takes a few seconds.</p>
            </div>
          )}
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-semibold">{auto ? "This may be approved as soon as you send it" : "You can cancel free until we approve"}</p>
            <p className="mt-1">{auto ? "Once it is approved" : "After that"} you can&apos;t cancel it yourself. You can send us a cancellation request, and our team decides on it and on any refund.</p>
          </div>
        </section>
      )}

      {step !== "service" && !(step === "where" && !addresses.length) && <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 backdrop-blur">
        <div className="mx-auto max-w-xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {missing.length > 0 && <p className="mb-2 text-center text-sm text-muted-foreground" aria-live="polite">{missing[0]}</p>}
          {step === "review" ? (
            <Button className="w-full" size="lg" loading={pending} disabled={!sub || !descOk || !photos.length || !addressOk || !whenOk || !key} onClick={submit}>{isUrgent ? "Send urgent request" : "Send request"}</Button>
          ) : (
            <Button className="w-full" size="lg" disabled={missing.length > 0} onClick={() => go(ALL_STEPS[idx + 1])}>Continue <ChevronRight /></Button>
          )}
        </div>
      </div>}
    </div>
  );
}
