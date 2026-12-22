"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
import { DataTable } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAction } from "@/lib/use-action";
import { openProDocument, reviewPro, reviewProDocument } from "@/lib/actions/admin";
import type { AdminProRow } from "@/lib/admin";
import { DOCUMENT_KIND_LABEL, DOCUMENT_STATE, PRO_STATUS } from "@/lib/pro-status";
import { fmtDateTime } from "@/lib/bookings";
import { toast } from "sonner";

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

/** Which actions fit each status. review_pro() enforces the same table. */
const ACTIONS = {
  approve: { label: "Verify Pro", desc: "They can go on duty and take jobs. Verify their photo ID below first.", note: false, variant: "default" as const },
  reject: { label: "Reject", desc: "They can fix what you describe and submit again.", note: true, variant: "destructive" as const },
  suspend: { label: "Suspend", desc: "They're taken off duty. Jobs they've claimed but not started go back to the pool.", note: true, variant: "destructive" as const },
  reinstate: { label: "Reinstate", desc: "They can go back on duty.", note: false, variant: "default" as const },
  deactivate: { label: "Deactivate", desc: "Closes the account to new work. Their history is kept. Coming back needs a new check.", note: true, variant: "destructive" as const },
  reactivate: { label: "Reactivate", desc: "Moves them to Pending so they can be checked again.", note: false, variant: "default" as const },
};
const BY_STATUS: Record<string, (keyof typeof ACTIONS)[]> = {
  draft: ["deactivate"],
  pending: ["approve", "reject", "deactivate"],
  approved: ["suspend", "deactivate"],
  rejected: ["deactivate"],
  suspended: ["reinstate", "deactivate"],
  deactivated: ["reactivate"],
};
type ProAction = keyof typeof ACTIONS;

export function ProDecision({ proId, status }: { proId: string; status: string }) {
  const available = BY_STATUS[status] ?? [];
  const [action, setAction] = useState<ProAction | null>(null);
  const [note, setNote] = useState("");
  const { pending, run } = useAction();
  if (!available.length) return null;
  const a = action ? ACTIONS[action] : null;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {available.map((k) => (
          <Button key={k} variant={ACTIONS[k].variant === "destructive" ? "outline" : "default"} className={ACTIONS[k].variant === "destructive" ? "text-destructive" : ""} onClick={() => { setNote(""); setAction(k); }}>
            {ACTIONS[k].label}
          </Button>
        ))}
      </div>
      <Dialog open={!!a} onOpenChange={(o) => !o && setAction(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{a?.label}</DialogTitle><DialogDescription>{a?.desc}</DialogDescription></DialogHeader>
          <Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={a?.note ? "Reason (the Pro sees this)" : "Optional note for the Pro"} aria-label="Note" />
          <DialogFooter>
            <Button variant={a?.variant} disabled={!!a?.note && note.trim().length < 3} loading={pending}
              onClick={() => action && run(() => reviewPro({ proId, action, note }), { onSuccess: () => setAction(null) })}>{a?.label}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ProDocuments({ documents }: { documents: { id: string; kind: string; state: "pending" | "verified" | "rejected"; review_note: string | null; created_at: string }[] }) {
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const { pending, run } = useAction();
  if (!documents.length) return <p className="text-sm text-muted-foreground">Nothing uploaded yet. A photo ID is needed before this Pro can be verified.</p>;

  async function open(id: string) {
    // Open the tab during the click so popup blockers allow it, then point it at the link.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    const r = await openProDocument(id);
    if (!r.ok || !r.data) {
      tab?.close();
      toast.error(r.ok ? "Could not open the document." : r.error);
      return;
    }
    if (tab) tab.location.href = r.data.url;
    else toast.error("Allow pop-ups for this site to open documents.");
  }

  return (
    <>
      <ul className="divide-y rounded-xl border text-sm">
        {documents.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-medium">{DOCUMENT_KIND_LABEL[d.kind] ?? d.kind}<Badge tone={DOCUMENT_STATE[d.state][1]}>{DOCUMENT_STATE[d.state][0]}</Badge></p>
              <p className="text-xs text-muted-foreground">Uploaded {fmtDateTime(d.created_at)}{d.review_note ? ` · ${d.review_note}` : ""}</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => open(d.id)}>Open</Button>
            {d.state !== "verified" && <Button size="sm" loading={pending} onClick={() => run(() => reviewProDocument({ documentId: d.id, state: "verified" }))}>Verify</Button>}
            {d.state !== "rejected" && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { setNote(""); setRejecting(d.id); }}>Reject</Button>}
          </li>
        ))}
      </ul>
      <Dialog open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reject document</DialogTitle><DialogDescription>The Pro sees this reason and can upload another.</DialogDescription></DialogHeader>
          <Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. The photo is blurred" aria-label="Reason" />
          <DialogFooter>
            <Button variant="destructive" loading={pending} disabled={note.trim().length < 3} onClick={() => rejecting && run(() => reviewProDocument({ documentId: rejecting, state: "rejected", note }), { onSuccess: () => setRejecting(null) })}>Reject</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
