"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
import { DataTable } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useAction } from "@/lib/use-action";
import { reviewPro, reviewProDocument } from "@/lib/actions/admin";
import type { AdminProRow } from "@/lib/admin";
import { PRO_STATUS } from "@/lib/pro-status";


export function ProsTable({ rows }: { rows: AdminProRow[] }) {
  const router = useRouter();
  const columns: ColumnDef<AdminProRow, unknown>[] = [
    {
      accessorKey: "full_name",
      header: "Pro",
      cell: ({ row: { original: p } }) => (
        <Link href={`/admin/pros/${p.id}`} className="block hover:underline" onClick={(e) => e.stopPropagation()}>
          <div className="font-medium">{p.full_name}</div>
          <div className="text-xs text-muted-foreground">{p.phone}</div>
        </Link>
      ),
    },
    { id: "skills", accessorFn: (p) => p.skills.join(", "), header: "Skills" },
    { id: "area", accessorFn: (p) => `${p.base_area ?? ""} ${p.base_pincode}`, header: "Base", cell: ({ row: { original: p } }) => <span>{p.base_area} <span className="text-muted-foreground">{p.base_pincode} · {p.radius_km} km</span></span> },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row: { original: p } }) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={PRO_STATUS[p.status][1]}>{PRO_STATUS[p.status][0]}</Badge>
          {p.status === "approved" && <Badge tone={p.availability === "available" ? "green" : "neutral"}>{p.availability === "available" ? "On duty" : "Off duty"}</Badge>}
        </div>
      ),
    },
    { accessorKey: "jobs_completed", header: "Jobs" },
    { accessorKey: "rating_avg", header: "Rating", cell: ({ row }) => (row.original.rating_avg !== null ? `★ ${row.original.rating_avg.toFixed(1)}` : "—") },
    { accessorKey: "releases_count", header: "Released" },
  ];
  return <DataTable columns={columns} data={rows} searchPlaceholder="Search name, phone, skill, pincode…" onRowClick={(p) => router.push(`/admin/pros/${p.id}`)} empty="No Pros here." pageSize={50} />;
}

export function DocumentReview({ documentId, state }: { documentId: string; state: string }) {
  const { pending, run } = useAction();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  return (
    <div className="flex gap-1.5">
      {state !== "verified" && <Button size="sm" variant="outline" loading={pending} onClick={() => run(() => reviewProDocument({ documentId, state: "verified" }))}><Check />Verify</Button>}
      {state !== "rejected" && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button size="sm" variant="ghost" className="text-destructive"><X />Reject</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Reject document</DialogTitle><DialogDescription>The Pro sees this note and can upload a new one.</DialogDescription></DialogHeader>
            <Textarea rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Photo is blurred; name not readable" aria-label="Reason" />
            <DialogFooter><Button variant="destructive" disabled={note.trim().length < 3} loading={pending} onClick={() => run(() => reviewProDocument({ documentId, state: "rejected", note }), { onSuccess: () => setOpen(false) })}>Reject</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

const ACTIONS = {
  approve: { label: "Approve", desc: "They can go on duty and take jobs. Requires a verified photo ID.", note: false, variant: "default" as const },
  reject: { label: "Return application", desc: "They see your note, can fix things and resend.", note: true, variant: "destructive" as const },
  suspend: { label: "Suspend", desc: "They're taken off duty. Jobs they've claimed but not started go back to the pool.", note: true, variant: "destructive" as const },
  reinstate: { label: "Reinstate", desc: "They can go back on duty.", note: false, variant: "default" as const },
};

export function ProDecision({ proId, status }: { proId: string; status: string }) {
  const available = (status === "pending" ? ["approve", "reject"] : status === "approved" ? ["suspend"] : status === "suspended" ? ["reinstate"] : []) as (keyof typeof ACTIONS)[];
  const [action, setAction] = useState<keyof typeof ACTIONS | null>(null);
  const [note, setNote] = useState("");
  const { pending, run } = useAction();
  if (!available.length) return null;
  const a = action ? ACTIONS[action] : null;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {available.map((k) => <Button key={k} variant={ACTIONS[k].variant === "destructive" ? "outline" : "default"} className={ACTIONS[k].variant === "destructive" ? "text-destructive" : ""} onClick={() => { setNote(""); setAction(k); }}>{ACTIONS[k].label}</Button>)}
      </div>
      <Dialog open={!!a} onOpenChange={(o) => !o && setAction(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{a?.label}</DialogTitle><DialogDescription>{a?.desc}</DialogDescription></DialogHeader>
          <Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={a?.note ? "Reason (the Pro sees this)" : "Message to the Pro (optional)"} aria-label="Note" />
          <DialogFooter>
            <Button variant={a?.variant} disabled={!!a?.note && note.trim().length < 3} loading={pending}
              onClick={() => action && run(() => reviewPro({ proId, action, note }), { onSuccess: () => setAction(null) })}>{a?.label}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
