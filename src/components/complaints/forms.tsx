"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { COMPLAINT_STATUS_LABEL, type ComplaintStatus } from "@/lib/validation/complaints";
import { createRevisit, raiseComplaint, updateComplaint } from "@/lib/actions/complaints";
import { SlotPicker, type SlotRow } from "@/components/booking/slot-picker";

export function ComplaintForm({ booking }: { booking: { id: string; label: string } | null }) {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [wantsRevisit, setWantsRevisit] = useState(true);
  const { pending, run } = useAction();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => raiseComplaint({ bookingId: booking?.id ?? null, subject, description, wantsRevisit: !!booking && wantsRevisit }), {
          refresh: false,
          onSuccess: (r) => { if (r.ok && r.data) router.push(`/app/complaints/${r.data.id}`); },
        });
      }}
    >
      {booking && <p className="rounded-xl bg-muted/60 px-3 py-2 text-sm">About request <span className="font-medium">{booking.label}</span></p>}
      <div className="space-y-1.5"><Label htmlFor="c-subject">Subject</Label><Input id="c-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={160} placeholder="e.g. Tap still leaking after repair" /></div>
      <div className="space-y-1.5"><Label htmlFor="c-desc">What happened?</Label><Textarea id="c-desc" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} /></div>
      {booking && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]" checked={wantsRevisit} onChange={(e) => setWantsRevisit(e.target.checked)} />
          I&apos;d like a Pro to come back and fix it
        </label>
      )}
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={subject.trim().length < 3 || description.trim().length < 5}>Submit complaint</Button>
    </form>
  );
}

/** Customer: comment while open, or reopen within 14 days of an outcome. */
export function CustomerComplaintReply({ complaintId, status, canReopen }: { complaintId: string; status: ComplaintStatus; canReopen: boolean }) {
  const [note, setNote] = useState("");
  const { pending, run } = useAction();
  const closed = status === "resolved" || status === "rejected";
  if (closed && !canReopen) return null;
  return (
    <div className="space-y-2 rounded-2xl border bg-card p-4">
      <Label htmlFor="c-reply">{closed ? "Not resolved? Tell us why and we'll reopen it." : "Add a comment"}</Label>
      <Textarea id="c-reply" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      <Button variant={closed ? "outline" : "default"} loading={pending} disabled={note.trim().length < 3}
        onClick={() => run(() => updateComplaint({ complaintId, to: closed ? "open" : status, note }), { onSuccess: () => setNote("") })}>
        {closed ? "Reopen complaint" : "Send"}
      </Button>
    </div>
  );
}

const NEXT: Record<ComplaintStatus, ComplaintStatus[]> = {
  open: ["in_review", "escalated", "resolved", "rejected"],
  in_review: ["escalated", "resolved", "rejected"],
  escalated: ["in_review", "resolved", "rejected"],
  resolved: ["open"],
  rejected: ["open"],
};

export function OfficeComplaintActions({ complaintId, status }: { complaintId: string; status: ComplaintStatus }) {
  const [to, setTo] = useState<ComplaintStatus>(status);
  const [note, setNote] = useState("");
  const [internal, setInternal] = useState(false);
  const { pending, run } = useAction();
  const outcome = to !== status && (to === "resolved" || to === "rejected");
  const needsNote = to === status || outcome || to === "open";
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="c-to">Action</Label>
        <NativeSelect id="c-to" value={to} onChange={(e) => { setTo(e.target.value as ComplaintStatus); if (["resolved", "rejected"].includes(e.target.value)) setInternal(false); }}>
          <option value={status}>Comment only</option>
          {NEXT[status].map((s) => <option key={s} value={s}>{s === "open" ? "Reopen" : `Mark ${COMPLAINT_STATUS_LABEL[s].toLowerCase()}`}</option>)}
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-note">{outcome ? "Outcome for the customer" : "Note"}</Label>
        <Textarea id="c-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      </div>
      {!outcome && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
          Internal note (hidden from the customer)
        </label>
      )}
      <Button className="w-full" loading={pending} disabled={needsNote && note.trim().length < 3}
        onClick={() => run(() => updateComplaint({ complaintId, to, note, internal }), { onSuccess: () => { setNote(""); setInternal(false); } })}>
        Save
      </Button>
    </div>
  );
}

export function RevisitDialog({ complaintId, slots }: { complaintId: string; slots: SlotRow[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" className="w-full"><CalendarPlus />Book free revisit</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Book a free revisit</DialogTitle><DialogDescription>Creates a no-charge booking for the same flat and service, linked to this complaint.</DialogDescription></DialogHeader>
        <SlotPicker slots={slots} date={date} slot={slot} onChange={(d, s) => { setDate(d); setSlot(s); }} />
        <DialogFooter>
          <Button loading={pending} disabled={!date || !slot}
            onClick={() => run(() => createRevisit({ complaintId, date, slot }), {
              refresh: false,
              onSuccess: (r) => { setOpen(false); if (r.ok && r.data) { toast.message("Revisit booked. It's offered to the original Pro first."); router.push(`/admin/jobs/${r.data.id}`); } },
            })}>
            Book revisit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
