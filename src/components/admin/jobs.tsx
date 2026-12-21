"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { ClipboardList, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DataTable } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { fmtKm, fmtWindow } from "@/lib/bookings";
import { addInternalNote, assignBooking, transitionBooking } from "@/lib/actions/bookings";
import { PriorityBadge, StatusBadge } from "@/components/booking/status";
import type { AdminJobRow, SuggestedPro } from "@/lib/admin";

const created = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function JobsTable({ rows, alertMinutes }: { rows: AdminJobRow[]; alertMinutes: number }) {
  const router = useRouter();
  const columns: ColumnDef<AdminJobRow, unknown>[] = [
    {
      accessorKey: "reference",
      header: "Job",
      cell: ({ row: { original: b } }) => (
        <Link href={`/admin/jobs/${b.id}`} className="block hover:underline" onClick={(e) => e.stopPropagation()}>
          <div className="font-medium">{b.issue ?? b.category}</div>
          <div className="text-xs text-muted-foreground">{b.reference} · {b.category} · {created.format(new Date(b.created_at))}</div>
        </Link>
      ),
    },
    { id: "where", accessorFn: (b) => `${b.area} ${b.pincode}`, header: "Where", cell: ({ row: { original: b } }) => <span>{b.area} <span className="text-muted-foreground">{b.pincode}</span></span> },
    { accessorKey: "customer", header: "Customer" },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row: { original: b } }) => (
        <div className="flex flex-wrap items-center gap-1">
          <StatusBadge status={b.status} />
          <PriorityBadge priority={b.priority} />
          {b.unclaimed_minutes !== null && b.unclaimed_minutes >= alertMinutes && <Badge tone="red">{b.unclaimed_minutes} min</Badge>}
        </div>
      ),
    },
    { id: "when", accessorFn: (b) => b.preferred_start, header: "Window", cell: ({ row: { original: b } }) => <span className="whitespace-nowrap">{b.priority === "emergency" ? "ASAP" : fmtWindow(b.preferred_start, b.preferred_end)}</span> },
    { accessorKey: "pro", header: "Pro", cell: ({ row }) => row.original.pro ?? <span className="text-muted-foreground">—</span> },
  ];
  return (
    <DataTable
      columns={columns}
      data={rows}
      searchPlaceholder="Search reference, area, customer, Pro…"
      onRowClick={(b) => router.push(`/admin/jobs/${b.id}`)}
      empty={<span className="inline-flex items-center gap-2"><ClipboardList className="h-4 w-4" />No jobs here.</span>}
      pageSize={50}
    />
  );
}

/** Staff fallback: pick from Pros ranked by the database, with the reasons each one fits or doesn't. */
export function AssignPanel({ bookingId, suggestions, currentProId }: { bookingId: string; suggestions: SuggestedPro[]; currentProId: string | null }) {
  const [note, setNote] = useState("");
  const { pending, run } = useAction();
  const [picked, setPicked] = useState<string | null>(null);
  const eligible = (p: SuggestedPro) => p.has_skill && !p.on_leave && !p.excluded;
  const sorted = [...suggestions].sort((a, b) => Number(eligible(b)) - Number(eligible(a)) || Number(b.in_area) - Number(a.in_area) || Number(b.on_duty) - Number(a.on_duty) || (a.distance_km ?? 999) - (b.distance_km ?? 999));
  return (
    <div className="space-y-3">
      {sorted.length === 0 ? <p className="text-sm text-muted-foreground">No approved Pros yet.</p> : (
        <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border">
          {sorted.map((p) => {
            const ok = eligible(p);
            return (
              <li key={p.pro_id}>
                <label className={cn("flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm", !ok && "cursor-not-allowed opacity-60", picked === p.pro_id && "bg-secondary")}>
                  <input type="radio" name="pro" className="mt-1" disabled={!ok || p.pro_id === currentProId} checked={picked === p.pro_id} onChange={() => setPicked(p.pro_id)} />
                  <span className="flex-1">
                    <span className="font-medium">{p.full_name}</span>
                    {p.pro_id === currentProId && <span className="text-muted-foreground"> · current</span>}
                    <span className="mt-0.5 flex flex-wrap gap-1">
                      {!p.has_skill && <Badge tone="red">No skill</Badge>}
                      {p.excluded && <Badge tone="red">Released this job</Badge>}
                      {p.on_leave && <Badge tone="amber">On leave</Badge>}
                      {p.in_area ? <Badge tone="green">In area</Badge> : <Badge tone="neutral">Outside area</Badge>}
                      {p.distance_km !== null && <Badge tone="neutral">{fmtKm(p.distance_km)}</Badge>}
                      <Badge tone={p.on_duty ? "green" : "neutral"}>{p.on_duty ? "On duty" : "Off duty"}</Badge>
                      {p.busy && <Badge tone="amber">Busy then</Badge>}
                      <Badge tone="neutral">{p.active_jobs} active</Badge>
                      {p.rating_avg !== null && <Badge tone="neutral">★ {Number(p.rating_avg).toFixed(1)}</Badge>}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="assign-note">Note to the Pro (optional)</Label>
        <Textarea id="assign-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <Button disabled={!picked} loading={pending} onClick={() => picked && run(() => assignBooking({ bookingId, proId: picked, note }), { onSuccess: () => { setPicked(null); setNote(""); } })}>
        <UserCheck />{currentProId ? "Reassign" : "Assign"}
      </Button>
      <p className="text-xs text-muted-foreground">The database rejects a Pro without the skill, on leave, or with a clashing job.</p>
    </div>
  );
}

export function NoteForm({ bookingId }: { bookingId: string }) {
  const [body, setBody] = useState("");
  const { pending, run } = useAction();
  return (
    <div className="space-y-2">
      <Textarea rows={2} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Only staff see these notes" aria-label="Internal note" />
      <Button size="sm" variant="outline" disabled={!body.trim()} loading={pending} onClick={() => run(() => addInternalNote(bookingId, body), { onSuccess: () => setBody("") })}>Add note</Button>
    </div>
  );
}

export function StaffCancel({ bookingId }: { bookingId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" className="text-destructive">Cancel job</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancel this job</DialogTitle>
          <DialogDescription>The customer and the Pro are notified with your reason.</DialogDescription>
        </DialogHeader>
        <Textarea rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" placeholder="Reason" />
        <DialogFooter>
          <Button variant="destructive" disabled={reason.trim().length < 3} loading={pending} onClick={() => run(() => transitionBooking({ bookingId, to: "cancelled", note: reason }), { onSuccess: () => setOpen(false) })}>Cancel job</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
