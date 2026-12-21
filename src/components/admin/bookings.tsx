"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, CalendarOff, CheckCircle2, ClipboardList, Clock, UserCheck, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Textarea, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DataTable } from "@/components/ui/data-table";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { fmtWindow, type BookingPriority, type BookingStatus } from "@/lib/bookings";
import { addInternalNote, assignBooking, suggestTechnicians, type Suggestion } from "@/lib/actions/bookings";
import { PriorityBadge, StatusBadge } from "@/components/booking/status";

export type BookingRow = {
  id: string;
  reference: string;
  status: BookingStatus;
  priority: BookingPriority;
  service: string;
  flat: string;
  technician: string | null;
  start: string | null;
  end: string | null;
  createdAt: string;
};

const created = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function BookingsTable({ rows }: { rows: BookingRow[] }) {
  const router = useRouter();
  const columns: ColumnDef<BookingRow, unknown>[] = [
    {
      accessorKey: "reference",
      header: "Request",
      cell: ({ row: { original: b } }) => (
        <Link href={`/admin/bookings/${b.id}`} className="block hover:underline" onClick={(e) => e.stopPropagation()}>
          <div className="font-medium">{b.service}</div>
          <div className="text-xs text-muted-foreground">{b.reference} · {created.format(new Date(b.createdAt))}</div>
        </Link>
      ),
    },
    { accessorKey: "flat", header: "Flat" },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row: { original: b } }) => (
        <div className="flex flex-wrap gap-1">
          <StatusBadge status={b.status} />
          <PriorityBadge priority={b.priority} />
        </div>
      ),
    },
    { id: "when", accessorFn: (b) => b.start ?? "", header: "Visit", cell: ({ row: { original: b } }) => <span className="whitespace-nowrap">{b.priority === "emergency" && !b.technician ? "ASAP" : fmtWindow(b.start, b.end)}</span> },
    { accessorKey: "technician", header: "Technician", cell: ({ row }) => row.original.technician ?? <span className="text-muted-foreground">—</span> },
  ];
  return (
    <DataTable
      columns={columns}
      data={rows}
      searchPlaceholder="Search reference, flat, service…"
      onRowClick={(b) => router.push(`/admin/bookings/${b.id}`)}
      empty={<span className="inline-flex items-center gap-2"><ClipboardList className="h-4 w-4" />No requests here.</span>}
      pageSize={50}
    />
  );
}

/** Assign or reassign: pick a visit window, see ranked technicians, assign. */
export function AssignPanel({
  bookingId,
  defaultDate,
  defaultTime,
  defaultMinutes,
  currentTechnicianId,
}: {
  bookingId: string;
  defaultDate: string;
  defaultTime: string;
  defaultMinutes: number;
  currentTechnicianId: string | null;
}) {
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState(defaultTime);
  const [minutes, setMinutes] = useState(defaultMinutes);
  const [instructions, setInstructions] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [loading, start] = useTransition();
  const { pending, run } = useAction();

  useEffect(() => {
    if (!date || !time) return;
    start(async () => {
      const r = await suggestTechnicians({ bookingId, date, time, durationMinutes: minutes });
      if (!r.ok) {
        setError(r.error);
        setSuggestions(null);
        return;
      }
      setError(null);
      setSuggestions(r.data ?? []);
      setChosen((c) => c ?? r.data?.find((s) => s.score > 0 && s.technician_id !== currentTechnicianId)?.technician_id ?? null);
    });
  }, [bookingId, date, time, minutes, currentTechnicianId]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2 space-y-1"><Label htmlFor="a-date">Date</Label><Input id="a-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="a-time">Time</Label><Input id="a-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></div>
        <div className="space-y-1">
          <Label htmlFor="a-dur">Duration</Label>
          <NativeSelect id="a-dur" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {[30, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m}m` : `${m / 60}h`}</option>)}
          </NativeSelect>
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-sm font-medium">Technicians {loading && <span className="text-xs font-normal text-muted-foreground">Checking…</span>}</div>
        <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border" role="radiogroup" aria-label="Technician">
          {(suggestions ?? []).map((s) => {
            const blocked = s.on_leave || s.conflict;
            return (
              <li key={s.technician_id}>
                <label className={cn("flex cursor-pointer items-start gap-3 px-3 py-2.5", chosen === s.technician_id && "bg-secondary/60", blocked && "cursor-not-allowed opacity-60")}>
                  <input type="radio" className="mt-1 accent-[hsl(var(--primary))]" name="tech" disabled={blocked} checked={chosen === s.technician_id} onChange={() => setChosen(s.technician_id)} aria-label={s.full_name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      {s.full_name}
                      {s.technician_id === currentTechnicianId && <Badge tone="outline">Current</Badge>}
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-1 text-[11px]">
                      {s.has_skill ? <Badge tone="green"><Wrench className="h-3 w-3" />Skilled</Badge> : <Badge tone="neutral">No matching skill</Badge>}
                      {s.on_leave && <Badge tone="violet"><CalendarOff className="h-3 w-3" />On leave</Badge>}
                      {s.conflict && <Badge tone="red"><AlertTriangle className="h-3 w-3" />Busy then</Badge>}
                      {s.outside_hours && <Badge tone="amber"><Clock className="h-3 w-3" />Outside hours</Badge>}
                      {s.availability !== "available" && <Badge tone="amber">{s.availability.replace("_", " ")}</Badge>}
                      <Badge tone="outline">{s.jobs_that_day}/{s.max_jobs} jobs that day</Badge>
                    </div>
                  </div>
                </label>
              </li>
            );
          })}
          {suggestions && !suggestions.length && <li className="px-3 py-4 text-sm text-muted-foreground">No active technicians. Add some under Technicians.</li>}
        </ul>
      </div>
      <div className="space-y-1"><Label htmlFor="a-ins">Instructions for the technician</Label><Textarea id="a-ins" rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Optional" /></div>
      <Button
        className="w-full"
        loading={pending}
        disabled={!chosen}
        onClick={() => run(() => assignBooking({ bookingId, technicianId: chosen, date, time, durationMinutes: minutes, instructions }))}
      >
        <UserCheck />{currentTechnicianId ? "Reassign" : "Assign"}
      </Button>
    </div>
  );
}

export function NoteForm({ bookingId }: { bookingId: string }) {
  const [body, setBody] = useState("");
  const { pending, run } = useAction();
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addInternalNote(bookingId, body), { onSuccess: () => setBody("") });
      }}
    >
      <Textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Visible to office staff only" aria-label="Internal note" />
      <Button type="submit" size="sm" variant="outline" loading={pending} disabled={!body.trim()}><CheckCircle2 />Add note</Button>
    </form>
  );
}
