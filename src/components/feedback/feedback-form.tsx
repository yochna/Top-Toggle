"use client";

import { compressImage } from "@/lib/compress-image";
import { useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { VoiceTextarea } from "@/components/ui/voice-textarea";
import { FEEDBACK_KIND, FEEDBACK_PROMISE, MAX_SCREENSHOT, SCREENSHOT_TYPES, type FeedbackKind } from "@/lib/validation/feedback";
import { cn } from "@/lib/utils";

const HINT: Record<FeedbackKind, string> = {
  problem: "What went wrong, and on which page?",
  suggestion: "What would make this better?",
  experience: "How was using the site or booking a visit?",
  support: "What do you need help with? Add your booking number if you have one.",
};

/** One form for visitors, customers and support requests. `member` hides the contact fields: we know who is writing. */
export function FeedbackForm({ kinds, member, onSent }: { kinds: FeedbackKind[]; member?: boolean; onSent?: () => void }) {
  const [kind, setKind] = useState(kinds[0]);
  const [message, setMessage] = useState("");
  const [shot, setShot] = useState<File | null>(null);
  const [error, setError] = useState<{ field?: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const err = (f: string) => (error?.field === f ? error.text : undefined);

  function choose(f: File | undefined) {
    if (file.current) file.current.value = "";
    if (!f) return;
    if (!(SCREENSHOT_TYPES as readonly string[]).includes(f.type)) return setError({ field: "screenshot", text: "Choose a JPG, PNG or WebP picture." });
    if (f.size > MAX_SCREENSHOT) return setError({ field: "screenshot", text: "That picture is over 4 MB. Choose a smaller one." });
    setError(null);
    setShot(f);
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (message.trim().length < 10) return setError({ field: "message", text: "Tell us a little more (at least 10 characters)" });
    const body = new FormData(e.currentTarget);
    body.set("kind", kind);
    body.set("message", message);
    body.set("page", window.location.pathname);
    setBusy(true);
    setError(null);
    if (shot) body.set("screenshot", await compressImage(shot));
    try {
      const res = await fetch("/api/feedback", { method: "POST", body });
      const j = await res.json();
      if (!res.ok) setError({ field: j.field, text: j.error ?? "Your message wasn't sent. Try again." });
      else { setSent(j.reference); setMessage(""); setShot(null); onSent?.(); }
    } catch {
      setError({ text: "No connection. Your message is still here, so try again." });
    }
    setBusy(false);
  }

  if (sent) return (
    <div role="status" className="rounded-2xl bg-brand-mint p-6 text-brand-navy">
      <CheckCircle2 className="h-8 w-8 text-brand-green" aria-hidden />
      <p className="mt-3 text-lg font-bold">Your message is with us</p>
      <p className="mt-1">{FEEDBACK_PROMISE}</p>
      <p className="mt-3">Your reference is <strong className="select-all tabular-nums">{sent}</strong>.{member ? <> Follow it in <Link href="/app/support" className="font-semibold underline underline-offset-4">Support</Link>.</> : " Keep it if you write to us again."}</p>
      <Button type="button" variant="outline" className="mt-5" onClick={() => setSent(null)}>Send another</Button>
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {kinds.length > 1 && (
        <fieldset>
          <legend className="mb-2 text-sm font-medium">What is it about?</legend>
          <div className="flex flex-wrap gap-2">
            {kinds.map((k) => (
              <label key={k} className={cn("flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", kind === k ? "border-primary bg-secondary text-brand-deep" : "bg-card hover:border-primary/50")}>
                <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />{FEEDBACK_KIND[k]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="feedback-message">Your message</Label>
        <VoiceTextarea id="feedback-message" value={message} onValue={setMessage} rows={4} maxLength={2000} placeholder={HINT[kind]} aria-invalid={!!err("message")} />
        <FieldError message={err("message")} />
      </div>
      {!member && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="feedback-name">Name (optional)</Label><Input id="feedback-name" name="name" autoComplete="name" maxLength={120} /></div>
          <div className="space-y-1.5"><Label htmlFor="feedback-contact">Phone or email (optional)</Label><Input id="feedback-contact" name="contact" maxLength={160} aria-invalid={!!err("contact")} /><FieldError message={err("contact")} /></div>
        </div>
      )}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="absolute left-[-9999px] h-px w-px" />
      <div>
        <input ref={file} type="file" accept={SCREENSHOT_TYPES.join(",")} className="sr-only" tabIndex={-1} aria-label="Screenshot" onChange={(e) => choose(e.target.files?.[0])} />
        {shot
          ? <p className="flex items-center gap-2 text-sm"><span className="min-w-0 truncate font-medium">{shot.name}</span><button type="button" onClick={() => setShot(null)} className="rounded-full p-2 hover:bg-muted" aria-label="Remove screenshot"><X className="h-4 w-4" /></button></p>
          : <Button type="button" variant="outline" onClick={() => file.current?.click()}><ImagePlus />Add a screenshot</Button>}
        <FieldError message={err("screenshot")} />
      </div>
      {error && !error.field && <p role="alert" className="text-sm font-medium text-destructive">{error.text}</p>}
      <div className="flex flex-wrap items-center gap-4"><Button type="submit" size="lg" loading={busy}>{kind === "support" ? "Send request" : "Send feedback"}</Button><p className="text-sm text-muted-foreground">We aim to resolve it within 48–72 hours.</p></div>
    </form>
  );
}
