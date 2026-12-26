"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, Copy, FileText, MessageCircle, UserPlus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { fmtDateTime } from "@/lib/bookings";
import { DOCUMENT_KIND_LABEL, DOCUMENT_STATE } from "@/lib/pro-status";
import { inviteText } from "@/lib/invite-link";
import { waMeLink, waShareLink } from "@/lib/waLinks";
import { cancelInvite, decideMembership, invitePro, openSocietyDocument, reviewSocietyDocument, saveReviewNotes, setCheck } from "@/lib/actions/societies";
import type { MembershipStatus, SocietyProDetail } from "@/lib/societies";

/** WhatsApp or copy. Nothing is sent until the admin taps. */
export function ShareInvite({ name, phone, society, link, small }: { name: string; phone: string; society: string; link: string; small?: boolean }) {
  const text = inviteText(name, society, link);
  const size = small ? "sm" : "lg";
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild size={size} variant={small ? "outline" : "default"}><a href={waMeLink(phone, text) || waShareLink(text)} target="_blank" rel="noopener noreferrer" aria-label={`Send the link to ${name} on WhatsApp`}><MessageCircle />{small ? "Send link" : "Send on WhatsApp"}</a></Button>
      <Button size={size} variant={small ? "ghost" : "outline"} aria-label={`Copy the link for ${name}`} onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Link copied."), () => toast.error("Couldn't copy. Use WhatsApp instead."))}><Copy />Copy link</Button>
    </div>
  );
}

const BLANK = { name: "", phone: "", email: "", note: "", skills: [] as string[] };
export function InviteProDialog({ societyId, society, trades }: { societyId: string; society: string; trades: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(BLANK);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<{ name: string; phone: string; link: string } | null>(null);
  const { pending, run } = useAction();
  const field = (k: "name" | "phone" | "email" | "note", label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1.5"><Label htmlFor={`invite-${k}`}>{label}</Label><Input id={`invite-${k}`} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} aria-invalid={!!errors[k]} {...props} /><FieldError message={errors[k]} /></div>
  );
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setV(BLANK); setErrors({}); setAdded(null); } }}>
      <DialogTrigger asChild><Button><UserPlus />Add a Pro</Button></DialogTrigger>
      <DialogContent>
        {added ? (
          <>
            <DialogHeader><DialogTitle>Now send {added.name} their link</DialogTitle><DialogDescription>It opens their form with these details filled in. Only one person can use it, within 30 days.</DialogDescription></DialogHeader>
            <ShareInvite {...added} society={society} />
            <ol className="space-y-2 text-sm">
              {["They create an account and add a photo ID.", "You get an alert. Open the ID, meet or call them, and complete every check.", "Press Approve. Only then can they get jobs."].map((t, i) => (
                <li key={t} className="flex gap-3"><span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground">{i + 1}</span><span className="pt-0.5">{t}</span></li>
              ))}
            </ol>
            <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Done</Button></DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader><DialogTitle>Add a Pro you trust</DialogTitle><DialogDescription>Adding someone doesn&apos;t approve them. You still check their photo ID and details before their first job.</DialogDescription></DialogHeader>
            <form id="invite" noValidate className="space-y-4" onSubmit={(e) => {
              e.preventDefault();
              setErrors({});
              run(async () => { const r = await invitePro({ societyId, ...v }); if (!r.ok && r.fieldErrors) setErrors(r.fieldErrors); return r; }, { onSuccess: (r) => { if (r.ok && r.data) setAdded({ name: v.name.trim(), phone: v.phone, link: r.data.link }); } });
            }}>
              <fieldset className="space-y-1.5">
                <legend className="text-sm font-medium">What work do they do?</legend>
                <div className="flex flex-wrap gap-2">
                  {trades.map((t) => {
                    const on = v.skills.includes(t.id);
                    return <button key={t.id} type="button" aria-pressed={on} onClick={() => setV({ ...v, skills: on ? v.skills.filter((x) => x !== t.id) : [...v.skills, t.id] })} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-medium", on ? "border-transparent bg-brand-deep text-white" : "bg-card hover:border-primary/40")}>{on && <Check className="h-4 w-4" aria-hidden />}{t.name}</button>;
                  })}
                </div>
                <FieldError message={errors.skills} />
              </fieldset>
              {field("name", "Full name", { autoComplete: "off" })}
              {field("phone", "Phone number", { inputMode: "tel", autoComplete: "off" })}
              <details><summary className="cursor-pointer py-2 text-sm font-medium">More details (optional)</summary><div className="space-y-4 pt-2">
                {field("email", "Email", { type: "email", autoComplete: "off" })}
                {field("note", "Note for your records", { maxLength: 500 })}
              </div></details>
            </form>
            <DialogFooter><Button type="submit" form="invite" loading={pending}>Add Pro</Button></DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function CancelInvite({ id }: { id: string }) {
  const { pending, run } = useAction();
  return <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => cancelInvite(id))}>Remove</Button>;
}

/** One small form for every "no": a reason, then the action. */
function ReasonDialog({ title, description, label, open, onOpenChange, pending, onSubmit }: { title: string; description: string; label: string; open: boolean; onOpenChange: (o: boolean) => void; pending: boolean; onSubmit: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => { setNote(""); onOpenChange(o); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <Textarea rows={3} maxLength={500} aria-label="Reason" value={note} onChange={(e) => setNote(e.target.value)} />
        <DialogFooter><Button variant="destructive" loading={pending} disabled={note.trim().length < 3} onClick={() => onSubmit(note)}>{label}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SocietyDocuments({ documents, canReview }: { documents: SocietyProDetail["documents"]; canReview: boolean }) {
  const [rejecting, setRejecting] = useState<string | null>(null);
  const { pending, run } = useAction();
  async function open(id: string) {
    // The tab has to open during the click, or the browser blocks it.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    const r = await openSocietyDocument(id);
    if (!r.ok || !r.data) { tab?.close(); return void toast.error(r.ok ? "Could not open the document." : r.error); }
    if (tab) tab.location.href = r.data.url;
    else toast.error("Allow pop-ups for this site to open documents.");
  }
  if (!documents.length) return <p className="text-sm text-muted-foreground">Nothing uploaded yet. The Pro needs to add a photo ID.</p>;
  return (
    <>
      <ul className="divide-y rounded-xl border text-sm">
        {documents.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-2 px-3.5 py-3">
            <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
              <p className="flex flex-wrap items-center gap-2 font-medium"><FileText className="h-4 w-4 text-muted-foreground" aria-hidden />{DOCUMENT_KIND_LABEL[d.kind] ?? d.kind}<Badge tone={DOCUMENT_STATE[d.state][1]}>{DOCUMENT_STATE[d.state][0]}</Badge></p>
              <p className="text-xs text-muted-foreground">Uploaded {fmtDateTime(d.created_at)}{d.note ? `. ${d.note}` : ""}</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => open(d.id)}>Open</Button>
            {canReview && d.state !== "verified" && <Button size="sm" loading={pending} onClick={() => run(() => reviewSocietyDocument(d.id, "verified"))}>Accept</Button>}
            {canReview && d.state !== "rejected" && <Button size="sm" variant="ghost" className="text-destructive" disabled={pending} onClick={() => setRejecting(d.id)}>Reject</Button>}
          </li>
        ))}
      </ul>
      <ReasonDialog title="Reject this document" description="The Pro sees your reason and can upload another." label="Reject document" open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)} pending={pending}
        onSubmit={(n) => rejecting && run(() => reviewSocietyDocument(rejecting, "rejected", n), { onSuccess: () => setRejecting(null) })} />
    </>
  );
}

export function Checklist({ membershipId, checks, canReview }: { membershipId: string; checks: SocietyProDetail["checks"]; canReview: boolean }) {
  const [failing, setFailing] = useState<string | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const { pending, run } = useAction();
  return (
    <>
      <ul className="space-y-3">
        {checks.map((c) => (
          <li key={c.key} className={cn("rounded-xl border p-4", c.state === "verified" ? "border-primary/30 bg-secondary/50" : c.state === "rejected" && "border-red-200 bg-red-50")}>
            <div className="flex items-start gap-3">
              <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full", c.state === "verified" ? "bg-primary text-white" : c.state === "rejected" ? "bg-red-600 text-white" : "border-2 bg-card")} aria-hidden>{c.state === "verified" ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : c.state === "rejected" ? <X className="h-3.5 w-3.5" strokeWidth={3} /> : null}</span>
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">{c.label}{!c.required && <span className="font-normal text-muted-foreground"> (optional)</span>}<span className="sr-only">{c.state === "verified" ? ", passed" : c.state === "rejected" ? ", not passed" : ", not checked"}</span></p>
                <p className="text-muted-foreground">{c.help}</p>
                {c.note && <p className="mt-1">{c.note}</p>}
                {c.checked_at && c.state !== "pending" && <p className="mt-1 text-xs text-muted-foreground">{c.checked_by ?? "Someone"}, {fmtDateTime(c.checked_at)}</p>}
                {canReview && c.state !== "verified" && (
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <Input aria-label={`Note for ${c.label}`} className="sm:flex-1" maxLength={500} placeholder="What you checked (optional)" value={note[c.key] ?? ""} onChange={(e) => setNote({ ...note, [c.key]: e.target.value })} />
                    <span className="flex gap-2">
                      <Button size="sm" className="h-11" loading={pending} onClick={() => run(() => setCheck({ membershipId, item: c.key, state: "verified", note: note[c.key] }))}>Passed</Button>
                      <Button size="sm" className="h-11" variant="outline" disabled={pending} onClick={() => setFailing(c.key)}>Not passed</Button>
                    </span>
                  </div>
                )}
                {canReview && c.state === "verified" && <button type="button" disabled={pending} onClick={() => setFailing(c.key)} className="mt-2 min-h-9 text-sm text-muted-foreground underline underline-offset-4">This no longer holds</button>}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <ReasonDialog title="Mark as not passed" description="Say what didn't match. If this Pro is already approved, their approval stops until it's fixed." label="Mark as not passed" open={!!failing} onOpenChange={(o) => !o && setFailing(null)} pending={pending}
        onSubmit={(n) => failing && run(() => setCheck({ membershipId, item: failing, state: "rejected", note: n }), { onSuccess: () => setFailing(null) })} />
    </>
  );
}

const ASK = {
  reject: ["Don't approve", "The Pro sees your reason, and can apply again once it's fixed."],
  suspend: ["Pause approval", "They stop getting jobs, and jobs they haven't started go to someone else. You can restore it later."],
  revoke: ["Withdraw approval", "They stop getting jobs, and jobs they haven't started go to someone else. To come back, every check starts again."],
} as const;

export function MembershipDecision({ membershipId, status, left, accountReady }: { membershipId: string; status: MembershipStatus; left: string[]; /** Why approval isn't possible yet, apart from the checks. */ accountReady: string | null }) {
  const [asking, setAsking] = useState<keyof typeof ASK | null>(null);
  const { pending, run } = useAction();
  const go = (action: string, reason?: string) => run(() => decideMembership({ membershipId, action, reason }), { onSuccess: () => setAsking(null) });
  const blocked = left.length ? `Still to check: ${left.join(", ").toLowerCase()}.` : accountReady;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {status === "pending" && <Button loading={pending} disabled={!!blocked} onClick={() => go("approve")}>Approve this Pro</Button>}
        {status === "pending" && <Button variant="outline" className="text-destructive" disabled={pending} onClick={() => setAsking("reject")}>Don&apos;t approve</Button>}
        {status === "approved" && <Button variant="outline" disabled={pending} onClick={() => setAsking("suspend")}>Pause approval</Button>}
        {status === "suspended" && <Button loading={pending} onClick={() => go("reinstate")}>Restore approval</Button>}
        {(status === "approved" || status === "suspended") && <Button variant="ghost" className="text-destructive" disabled={pending} onClick={() => setAsking("revoke")}>Withdraw approval</Button>}
        {status === "revoked" && <Button variant="outline" loading={pending} onClick={() => go("reopen")}>Check this Pro again</Button>}
      </div>
      {status === "approved" && left.length > 0 && <p className="text-sm font-medium text-amber-800">New check to do: {left.join(", ").toLowerCase()}. They get no new jobs until it&apos;s done.</p>}
      {status === "pending" && blocked && <p className="text-sm text-muted-foreground">{blocked}</p>}
      <ReasonDialog title={asking ? ASK[asking][0] : ""} description={asking ? ASK[asking][1] : ""} label={asking ? ASK[asking][0] : ""} open={!!asking} onOpenChange={(o) => !o && setAsking(null)} pending={pending} onSubmit={(n) => asking && go(asking, n)} />
    </div>
  );
}

export function ReviewNotes({ membershipId, notes }: { membershipId: string; notes: string }) {
  const [v, setV] = useState(notes);
  const { pending, run } = useAction();
  return (
    <div className="space-y-2">
      <Textarea aria-label="Notes" rows={4} maxLength={2000} value={v} onChange={(e) => setV(e.target.value)} placeholder="Only society admins and Tap & Toggle see these" />
      <Button size="sm" variant="outline" loading={pending} disabled={v === notes} onClick={() => run(() => saveReviewNotes(membershipId, v))}>Save notes</Button>
    </div>
  );
}
