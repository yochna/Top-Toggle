"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarClock, Camera, CheckCircle2, RotateCcw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/misc";
import { VoiceTextarea } from "@/components/ui/voice-textarea";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import type { BookingStatus } from "@/lib/bookings";
import { getSlots, registerAttachments, requestCancellation, rescheduleBooking, transitionBooking } from "@/lib/actions/bookings";
import { SlotPicker, type SlotRow } from "./slot-picker";
import { PhotoPicker } from "./photo-picker";
import { uploadBookingPhotos } from "./upload";
import { reach } from "@/lib/reach";

/** Status change that needs a short note (cancel, reopen). */
export function NoteTransitionDialog({
  bookingId,
  to,
  title,
  description,
  label,
  placeholder,
  trigger,
  required = true,
  destructive,
}: {
  bookingId: string;
  to: BookingStatus;
  title: string;
  description?: string;
  label: string;
  placeholder?: string;
  trigger: React.ReactNode;
  required?: boolean;
  destructive?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor={`note-${to}`}>{label}</Label>
          <VoiceTextarea id={`note-${to}`} rows={3} value={note} onValue={setNote} placeholder={placeholder} maxLength={1000} />
        </div>
        <DialogFooter>
          <Button
            variant={destructive ? "destructive" : "default"}
            loading={pending}
            disabled={required && note.trim().length < 3}
            onClick={() => run(() => transitionBooking({ bookingId, to, note }), { onSuccess: () => setOpen(false) })}
          >
            {title}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TransitionButton({ bookingId, to, children, variant, note, confirmText, className }: { bookingId: string; to: BookingStatus; children: React.ReactNode; variant?: "default" | "outline" | "secondary"; note?: string; confirmText?: string; className?: string }) {
  const { pending, run } = useAction();
  return (
    <Button
      variant={variant}
      className={className}
      loading={pending}
      onClick={() => {
        if (confirmText && !confirm(confirmText)) return;
        run(() => transitionBooking({ bookingId, to, note }));
      }}
    >
      {children}
    </Button>
  );
}

export function RescheduleDialog({ bookingId, today, trigger }: { bookingId: string; today: string; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [slots, setSlots] = useState<SlotRow[] | null>(null);
  useEffect(() => {
    if (!open) return setSlots(null);
    void reach(() => getSlots(today, 14, { bookingId })).then((r) => { if (r.ok) setSlots(r.data ?? []); else toast.error(r.error); });
  }, [open, bookingId, today]);
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button variant="outline"><CalendarClock />Change the time</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Choose a new time</DialogTitle>
          <DialogDescription>Our team approves the new time, and you&apos;re told who is coming.</DialogDescription>
        </DialogHeader>
        {slots ? <SlotPicker slots={slots} date={date} slot={slot} onChange={(d, s) => { setDate(d); setSlot(s); }} /> : <Skeleton className="h-40 w-full" />}
        <DialogFooter>
          <Button loading={pending} disabled={!date || !slot} onClick={() => run(() => rescheduleBooking({ bookingId, date, slot }), { onSuccess: () => setOpen(false) })}>
            Save new time
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AddPhotosDialog({ bookingId, kind = "issue", trigger }: { bookingId: string; kind?: "issue" | "before" | "after"; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button variant="outline"><Camera />Add photos</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{kind === "before" ? "Before photos" : kind === "after" ? "Photos of the finished work" : "Add photos"}</DialogTitle>{kind === "after" && <DialogDescription>Show the finished work clearly. The customer sees these before giving the completion code.</DialogDescription>}</DialogHeader>
        <PhotoPicker files={files} onChange={setFiles} />
        <DialogFooter>
          <Button
            loading={pending}
            disabled={!files.length}
            onClick={() =>
              start(async () => {
                const up = await uploadBookingPhotos(bookingId, files);
                const r = up.paths.length ? await reach(() => registerAttachments(bookingId, kind, up.paths)) : { ok: false as const, error: "Upload failed." };
                if (!r.ok) return void toast.error(r.error);
                if (up.failed.length) toast.warning(`${up.failed.length} photo(s) failed to upload.`);
                else toast.success("Photos added.");
                setFiles([]);
                setOpen(false);
                router.refresh();
              })
            }
          >
            Upload
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Customer's choices once the Pro marks the work complete. */
export function CompletionPrompt({ bookingId }: { bookingId: string }) {
  return (
    <div className="grid grid-cols-2 gap-2">
        <TransitionButton bookingId={bookingId} to="closed"><CheckCircle2 />Yes, it&apos;s fixed</TransitionButton>
        <NoteTransitionDialog
          bookingId={bookingId}
          to="in_progress"
          title="Not fixed"
          label="What's still wrong?"
          placeholder="e.g. The fan is still making a noise"
          trigger={<Button variant="outline"><RotateCcw />Not fixed</Button>}
        />
    </div>
  );
}

export function CancelDialog({ bookingId }: { bookingId: string }) {
  return (
    <NoteTransitionDialog
      bookingId={bookingId}
      to="cancelled"
      title="Cancel booking"
      description="It's free, because our team hasn't approved it yet. This can't be undone."
      label="Reason"
      placeholder="e.g. Fixed it myself"
      destructive
      trigger={<Button variant="ghost" className="text-destructive hover:text-destructive"><XCircle />Cancel booking</Button>}
    />
  );
}

/** After approval a cancellation is a request, and our team decides. */
export function RequestCancellationDialog({ bookingId, paid }: { bookingId: string; paid: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="ghost" className="text-destructive hover:text-destructive"><XCircle />Ask us to cancel</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ask us to cancel this booking</DialogTitle>
          <DialogDescription>It&apos;s already approved, so our team has to decide. The booking stays on until they do.{paid ? " They also decide whether the visit charge is refunded." : ""}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="cancel-reason">Why do you need to cancel?</Label>
          <VoiceTextarea id="cancel-reason" rows={3} value={reason} onValue={setReason} maxLength={500} placeholder="e.g. I have to travel that day" />
        </div>
        <DialogFooter>
          <Button variant="destructive" loading={pending} disabled={reason.trim().length < 5} onClick={() => run(() => requestCancellation({ bookingId, reason }), { onSuccess: () => { setOpen(false); setReason(""); } })}>Send request</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
