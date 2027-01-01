"use client";

import { compressImage, DOCUMENT_PHOTO } from "@/lib/compress-image";
import { useRef, useState } from "react";
import Link from "next/link";
import { Check, FileText, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { ShareInvite } from "@/components/society/admin-side";
import { addPro } from "@/lib/actions/societies";
import { createClient } from "@/lib/supabase/client";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES } from "@/lib/pro-status";

const FILES = [["id_proof", "Photo ID", "Aadhaar, PAN, driving licence, voter ID or passport"], ["certificate", "Trade certificate (optional)", "If they have one"]] as const;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
// What to write for the usual checks. A check our team adds later gets the general one.
const EXAMPLE: Record<string, string> = {
  identity_document: "e.g. Aadhaar card, clear and in date", photo_match: "e.g. Met them, same person as the ID", phone: "e.g. Called today and spoke to them",
  address_society: "e.g. Lives nearby, works here since 2019", experience: "e.g. 5 years with a local contractor", reference: "e.g. Mr Joshi, B-204, uses them often", skill: "e.g. Fixed taps and a tank here",
};
type Picked = { file: File; path?: string };

export function AddProForm({ societyId, society, trades, checks }: { societyId: string; society: string; trades: { id: string; name: string }[]; checks: { key: string; label: string; help: string }[] }) {
  const [v, setV] = useState({ name: "", phone: "", email: "", experienceYears: "", area: "", pincode: "" });
  const [skills, setSkills] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Partial<Record<string, Picked>>>({});
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [link, setLink] = useState<string | null>(null);
  const { pending, run } = useAction();
  const form = useRef<HTMLFormElement>(null);

  const clear = (k: string) => setErrors((e) => (e[k] ? { ...e, [k]: "" } : e));
  const field = (k: keyof typeof v, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1.5"><Label htmlFor={`add-${k}`}>{label}</Label><Input id={`add-${k}`} autoComplete="off" value={v[k]} onChange={(e) => { setV({ ...v, [k]: e.target.value }); clear(k); }} aria-invalid={!!errors[k]} {...props} /><FieldError message={errors[k]} /></div>
  );
  function pick(kind: string, file: File | undefined) {
    if (!file) return;
    const problem = !DOCUMENT_TYPES.includes(file.type) ? "Use a JPG, PNG, WebP or PDF file." : file.size > MAX_DOCUMENT_BYTES ? "That file is larger than 10 MB." : "";
    setErrors({ ...errors, [kind]: problem, ...(kind === "id_proof" && { documents: "" }) });
    if (!problem) setFiles({ ...files, [kind]: { file } });
  }
  function show(e: Record<string, string>) {
    setErrors(e);
    // After the messages are on the page, go to the first one.
    setTimeout(() => form.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
  }
  async function save() {
    // Files last: nothing is uploaded while something else is missing.
    const missing: Record<string, string> = {};
    if (v.name.trim().length < 2) missing.name = "Enter their name";
    if (!v.phone.trim()) missing.phone = "Enter a phone number";
    if (!skills.length) missing.skills = "Choose what work they do";
    if (!/^\d{1,2}$/.test(v.experienceYears.trim())) missing.experienceYears = "Enter their years of work";
    if (v.area.trim().length < 2) missing.area = "Enter the area they live in";
    if (!/^[1-9]\d{5}$/.test(v.pincode)) missing.pincode = "Enter a 6-digit pincode";
    if (!files.id_proof) missing.documents = "Add their photo ID";
    for (const c of checks) if ((notes[c.key] ?? "").trim().length < 3) missing[`checks.${c.key}`] = "Say what you checked";
    if (!agreed) missing.agreed = "Ask them first, then tick this";
    if (Object.keys(missing).length) { show(missing); return { ok: false as const, error: "Some details are missing." }; }

    const documents: { kind: string; path: string }[] = [];
    for (const [kind, f] of Object.entries(files)) {
      if (!f) continue;
      if (!f.path) {
        const sent = await compressImage(f.file, DOCUMENT_PHOTO);
        const path = `${societyId}/${crypto.randomUUID()}.${EXT[sent.type]}`;
        const { error } = await createClient().storage.from("pro-documents").upload(path, sent, { contentType: sent.type, upsert: false });
        if (error) return { ok: false as const, error: "A file didn't upload. Check your connection and try again." };
        f.path = path; // a second try doesn't send it again
      }
      documents.push({ kind, path: f.path });
    }
    const r = await addPro({ societyId, ...v, skills, documents, checks: Object.fromEntries(checks.map((c) => [c.key, notes[c.key]])), agreed });
    if (!r.ok && r.fieldErrors) show(r.fieldErrors);
    return r;
  }

  if (link) return (
    <section className="space-y-5 rounded-2xl border bg-card p-5">
      <div><h2 className="text-lg font-bold">Now send {v.name.trim()} their link</h2><p className="mt-1 text-sm text-muted-foreground">It is only for them, and works for 30 days.</p></div>
      <ShareInvite name={v.name.trim()} phone={v.phone} society={society} link={link} verified />
      <ol className="space-y-2 text-sm">
        {["They create an account. Your details are already filled in.", "They add their UPI ID and send it to you.", "You get an alert. Call them to make sure the account is theirs, then approve."].map((t, i) => (
          <li key={t} className="flex gap-3"><span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground">{i + 1}</span><span className="pt-0.5">{t}</span></li>
        ))}
      </ol>
      <Button asChild variant="outline"><Link href={`/society?society=${societyId}`}>Done</Link></Button>
    </section>
  );

  const done = checks.filter((c) => (notes[c.key] ?? "").trim().length >= 3).length;
  return (
    <form ref={form} noValidate className="space-y-8" onSubmit={(e) => { e.preventDefault(); setErrors({}); run(save, { onSuccess: (r) => { if (r.ok && r.data) { setLink(r.data.link); window.scrollTo(0, 0); } } }); }}>
      <section className="space-y-4">
        <h2 className="text-lg font-bold">Who they are</h2>
        {field("name", "Full name, as on their ID")}
        {field("phone", "Mobile number", { inputMode: "tel", placeholder: "98XXXXXXXX" })}
        {field("email", "Email (optional)", { type: "email" })}
        <div className="grid grid-cols-[1fr_8rem] gap-3">{field("area", "Area they live in")}{field("pincode", "Pincode", { inputMode: "numeric", maxLength: 6 })}</div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold">Their work</h2>
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">What work do they do?</legend>
          <div className="flex flex-wrap gap-2">
            {trades.map((t) => {
              const on = skills.includes(t.id);
              return <button key={t.id} type="button" aria-pressed={on} onClick={() => { setSkills(on ? skills.filter((x) => x !== t.id) : [...skills, t.id]); clear("skills"); }} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-medium", on ? "border-transparent bg-brand-deep text-white" : "bg-card hover:border-primary/40")}>{on && <Check className="h-4 w-4" aria-hidden />}{t.name}</button>;
            })}
          </div>
          <FieldError message={errors.skills} />
        </fieldset>
        <div className="max-w-40">{field("experienceYears", "Years of work", { inputMode: "numeric", maxLength: 2 })}</div>
      </section>

      <section className="space-y-3">
        <div><h2 className="text-lg font-bold">Their documents</h2><p className="text-sm text-muted-foreground">Take a photo or choose a file, up to 10 MB. Only you, your society&apos;s other admins and Tap &amp; Toggle&apos;s verification team can open it.</p></div>
        {FILES.map(([kind, label, help]) => {
          const f = files[kind];
          return (
            <div key={kind} className="space-y-1.5 rounded-2xl border bg-card p-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1 basis-44"><Label htmlFor={`file-${kind}`}>{label}</Label><p className="break-words text-sm text-muted-foreground">{f ? <><FileText className="mr-1 inline h-4 w-4" aria-hidden />{f.file.name}</> : help}</p></div>
                <Button asChild type="button" variant="outline"><label htmlFor={`file-${kind}`} className="cursor-pointer"><Upload />{f ? "Change" : "Choose file"}</label></Button>
                {f && <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${label}`} onClick={() => setFiles({ ...files, [kind]: undefined })}><X /></Button>}
                <input id={`file-${kind}`} type="file" className="sr-only" accept={DOCUMENT_TYPES.join(",")} onChange={(e) => { pick(kind, e.target.files?.[0]); e.target.value = ""; }} />
              </div>
              <FieldError message={errors[kind] || (kind === "id_proof" ? errors.documents : undefined)} />
            </div>
          );
        })}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3"><h2 className="text-lg font-bold">What you checked</h2><span className="text-sm text-muted-foreground" aria-live="polite">{done} of {checks.length} done</span></div>
        <p className="text-sm text-muted-foreground">Do each check, then write a few words about it. Your name is saved with it. Don&apos;t write ID numbers here.</p>
        <ul className="space-y-3">
          {checks.map((c) => {
            const ok = (notes[c.key] ?? "").trim().length >= 3;
            return (
              <li key={c.key} className={cn("space-y-2 rounded-2xl border p-4", ok ? "border-primary/30 bg-secondary/50" : "bg-card")}>
                <div className="flex items-start gap-3">
                  <span aria-hidden className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full", ok ? "bg-primary text-white" : "border-2 bg-card")}>{ok && <Check className="h-3.5 w-3.5" strokeWidth={3} />}</span>
                  <div className="text-sm"><Label htmlFor={`check-${c.key}`} className="font-semibold">{c.label}</Label><p className="text-muted-foreground">{c.help}</p></div>
                </div>
                <Input id={`check-${c.key}`} className="bg-card" maxLength={500} placeholder={EXAMPLE[c.key] ?? "What you checked"} value={notes[c.key] ?? ""} onChange={(e) => { setNotes({ ...notes, [c.key]: e.target.value }); clear(`checks.${c.key}`); }} aria-invalid={!!errors[`checks.${c.key}`]} />
                <FieldError message={errors[`checks.${c.key}`]} />
              </li>
            );
          })}
        </ul>
      </section>

      <div className="space-y-1.5">
        <label className="flex items-start gap-3 rounded-2xl border bg-card p-4 text-sm"><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); clear("agreed"); }} /><span>I&apos;ve told this person I&apos;m adding them, and they agreed to me sharing these details and their photo ID with Tap &amp; Toggle.</span></label>
        <FieldError message={errors.agreed} />
      </div>
      <Button type="submit" size="lg" className="w-full" loading={pending}>Add this Pro</Button>
    </form>
  );
}
