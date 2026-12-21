"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarClock, Camera, CheckCircle2, RotateCcw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import type { BookingStatus } from "@/lib/bookings";
import { registerAttachments, rescheduleBooking, transitionBooking } from "@/lib/actions/bookings";
import { SlotPicker, type SlotRow } from "./slot-picker";
import { PhotoPicker } from "./photo-picker";
import { uploadBookingPhotos } from "./upload";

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
          <Textarea id={`note-${to}`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={placeholder} maxLength={1000} />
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

export function RescheduleDialog({ bookingId, slots, trigger }: { bookingId: string; slots: SlotRow[]; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button variant="outline"><CalendarClock />Reschedule</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Choose a new time</DialogTitle>
          <DialogDescription>If a technician was already scheduled, the office will re-confirm with them.</DialogDescription>
        </DialogHeader>
        <SlotPicker slots={slots} date={date} slot={slot} onChange={(d, s) => { setDate(d); setSlot(s); }} />
        <DialogFooter>
          <Button loading={pending} disabled={!date || !slot} onClick={() => run(() => rescheduleBooking({ bookingId, date, slot }), { onSuccess: () => setOpen(false) })}>
            Reschedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AddPhotosDialog({ bookingId, societyId, kind = "issue", trigger }: { bookingId: string; societyId: string; kind?: "issue" | "before" | "after"; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button variant="outline"><Camera />Add photos</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{kind === "before" ? "Before photos" : kind === "after" ? "After photos" : "Add photos"}</DialogTitle></DialogHeader>
        <PhotoPicker files={files} onChange={setFiles} />
        <DialogFooter>
          <Button
            loading={pending}
            disabled={!files.length}
            onClick={() =>
              start(async () => {
                const up = await uploadBookingPhotos(societyId, bookingId, files);
                const r = up.paths.length ? await registerAttachments(bookingId, kind, up.paths) : { ok: false as const, error: "Upload failed." };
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

/** Resident's choices once the technician marks the work complete. */
export function CompletionPrompt({ bookingId }: { bookingId: string }) {
  return (
    <div className="rounded-2xl border border-primary/30 bg-secondary/60 p-4">
      <div className="font-medium">Is the problem fixed?</div>
      <p className="mt-0.5 text-sm text-muted-foreground">Confirm to close the request, or tell us what's still wrong.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <TransitionButton bookingId={bookingId} to="closed"><CheckCircle2 />Yes, it's fixed</TransitionButton>
        <NoteTransitionDialog
          bookingId={bookingId}
          to="in_progress"
          title="Not fixed"
          label="What's still wrong?"
          placeholder="e.g. The fan is still making a noise"
          trigger={<Button variant="outline"><RotateCcw />Not fixed</Button>}
        />
      </div>
    </div>
  );
}

export function CancelDialog({ bookingId }: { bookingId: string }) {
  return (
    <NoteTransitionDialog
      bookingId={bookingId}
      to="cancelled"
      title="Cancel request"
      description="The office and any assigned technician will be told."
      label="Reason"
      placeholder="e.g. Fixed it myself"
      destructive
      trigger={<Button variant="ghost" className="text-destructive hover:text-destructive"><XCircle />Cancel request</Button>}
    />
  );
}
