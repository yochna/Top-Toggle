"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
import { DataTable } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useAction } from "@/lib/use-action";
import { fmtWindow } from "@/lib/bookings";
import { addInternalNote, transitionBooking } from "@/lib/actions/bookings";
import { PriorityBadge, StatusBadge } from "@/components/booking/status";
import { JobRow } from "./job-row";
import type { AdminJobRow } from "@/lib/admin";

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
      phoneRow={(b) => <JobRow j={b} late={(b.unclaimed_minutes ?? 0) >= alertMinutes} />}
      onRowClick={(b) => router.push(`/admin/jobs/${b.id}`)}
      empty={<span className="inline-flex items-center gap-2"><ClipboardList className="h-4 w-4" />No jobs here.</span>}
      pageSize={50}
    />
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
