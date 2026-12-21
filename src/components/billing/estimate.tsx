"use client";

import { useState } from "react";
import { Check, FileText, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { inr } from "@/lib/bookings";
import { ESTIMATE_KINDS, ESTIMATE_KIND_LABEL } from "@/lib/validation/billing";
import { decideEstimate, submitEstimate } from "@/lib/actions/billing";

type Line = { kind: string; description: string; quantity: number; unit_price: number; line_total: number };
export type EstimateProps = { id: string; version: number; status: string; description: string; total_amount: number; items: Line[]; decision_note: string | null };

const STATUS: Record<string, { label: string; tone: "amber" | "green" | "red" | "neutral" }> = {
  pending: { label: "Awaiting approval", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  rejected: { label: "Rejected", tone: "red" },
  superseded: { label: "Replaced", tone: "neutral" },
};

export function EstimateView({ estimate, compact }: { estimate: EstimateProps; compact?: boolean }) {
  const s = STATUS[estimate.status] ?? STATUS.pending!;
  return (
    <div className={compact ? "text-sm" : "rounded-2xl border bg-card text-sm"}>
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <span className="flex items-center gap-2 font-medium"><FileText className="h-4 w-4 text-muted-foreground" />Estimate v{estimate.version}</span>
        <Badge tone={s.tone}>{s.label}</Badge>
      </div>
      <p className="px-4 pt-1 text-muted-foreground">{estimate.description}</p>
      <table className="mt-2 w-full">
        <tbody className="divide-y">
          {estimate.items.map((i, n) => (
            <tr key={n}>
              <td className="py-2 pl-4 pr-2">
                <div>{i.description}</div>
                <div className="text-xs text-muted-foreground">{ESTIMATE_KIND_LABEL[i.kind as keyof typeof ESTIMATE_KIND_LABEL] ?? i.kind} · {i.quantity} × {inr(i.unit_price)}</div>
              </td>
              <td className="py-2 pr-4 text-right tabular">{inr(i.line_total)}</td>
            </tr>
          ))}
          <tr className="font-semibold"><td className="py-2.5 pl-4">Total</td><td className="py-2.5 pr-4 text-right tabular">{inr(estimate.total_amount)}</td></tr>
        </tbody>
      </table>
      {estimate.decision_note && <p className="border-t px-4 py-2 text-xs text-muted-foreground">Note: {estimate.decision_note}</p>}
    </div>
  );
}

/** Resident approves/rejects; the office decides on the resident's behalf with a note. */
export function EstimateDecision({ estimateId, office }: { estimateId: string; office?: boolean }) {
  const [open, setOpen] = useState<null | "approve" | "reject">(null);
  const [note, setNote] = useState("");
  const { pending, run } = useAction();
  const needNote = office || open === "reject";
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button variant="outline" onClick={() => { setNote(""); setOpen("reject"); }}><X />Reject</Button>
      {office ? (
        <Button onClick={() => { setNote(""); setOpen("approve"); }}><Check />Approve</Button>
      ) : (
        <Button loading={pending && !open} onClick={() => run(() => decideEstimate({ estimateId, approve: true }))}><Check />Approve</Button>
      )}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{open === "approve" ? "Approve on the resident's behalf" : "Reject estimate"}</DialogTitle>
            <DialogDescription>{office ? "Record how the resident gave their decision." : "The technician and office will see your reason."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="est-note">{office ? "Note" : "Reason"}</Label>
            <Textarea id="est-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
              placeholder={office ? "e.g. Approved by phone at 4:10 pm" : "e.g. Too expensive, please fix only the switch"} />
          </div>
          <DialogFooter>
            <Button
              variant={open === "reject" ? "destructive" : "default"}
              loading={pending}
              disabled={needNote && note.trim().length < 3}
              onClick={() => run(() => decideEstimate({ estimateId, approve: open === "approve", note }), { onSuccess: () => setOpen(null) })}
            >
              {open === "approve" ? "Approve" : "Reject"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type Draft = { kind: string; description: string; quantity: string; unitPrice: string };
const blank = (kind = "labour"): Draft => ({ kind, description: "", quantity: "1", unitPrice: "" });

export function EstimateForm({ bookingId, trigger, revising }: { bookingId: string; trigger: React.ReactNode; revising?: boolean }) {
  const [open, setOpen] = useState(false);
  const [desc, setDesc] = useState("");
  const [lines, setLines] = useState<Draft[]>([blank("labour"), blank("material")]);
  const { pending, run } = useAction();
  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0);
  const filled = lines.filter((l) => l.description.trim());
  const valid = desc.trim().length >= 3 && filled.length > 0 && filled.every((l) => Number(l.quantity) > 0 && l.unitPrice !== "" && Number(l.unitPrice) >= 0);
  const set = (i: number, patch: Partial<Draft>) => setLines((ls) => ls.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{revising ? "Revise estimate" : "Send estimate"}</DialogTitle>
          <DialogDescription>The resident must approve before you continue. {revising ? "This replaces the estimate waiting for approval." : ""}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="est-desc">Work needed</Label>
            <Textarea id="est-desc" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={2000} placeholder="e.g. Kitchen wiring is burnt; replace 10 m of wire and the switch" />
          </div>
          <div className="space-y-3">
            {lines.map((l, i) => (
              <div key={i} className="rounded-xl border p-3" data-testid="estimate-line">
                <div className="grid grid-cols-[110px_1fr_auto] gap-2">
                  <NativeSelect aria-label="Type" value={l.kind} onChange={(e) => set(i, { kind: e.target.value })}>
                    {ESTIMATE_KINDS.map((k) => <option key={k} value={k}>{ESTIMATE_KIND_LABEL[k]}</option>)}
                  </NativeSelect>
                  <Input aria-label="Description" value={l.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="Description" maxLength={200} />
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, n) => n !== i))}><Trash2 /></Button>
                </div>
                <div className="mt-2 grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                  <Input aria-label="Quantity" type="number" inputMode="decimal" min="0" step="0.5" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} />
                  <Input aria-label="Unit price" type="number" inputMode="decimal" min="0" step="1" value={l.unitPrice} onChange={(e) => set(i, { unitPrice: e.target.value })} placeholder="₹ each" />
                  <span className="w-20 text-right text-sm tabular">{inr((Number(l.quantity) || 0) * (Number(l.unitPrice) || 0))}</span>
                </div>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" disabled={lines.length >= 30} onClick={() => setLines((ls) => [...ls, blank("material")])}><Plus />Add line</Button>
          </div>
          <div className="flex justify-between border-t pt-3 font-semibold"><span>Total</span><span className="tabular">{inr(total)}</span></div>
        </div>
        <DialogFooter>
          <Button
            loading={pending}
            disabled={!valid}
            onClick={() =>
              run(
                () => submitEstimate({
                  bookingId, description: desc,
                  items: filled.map((l) => ({ kind: l.kind, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice })),
                }),
                { onSuccess: () => { setOpen(false); setDesc(""); setLines([blank("labour"), blank("material")]); } },
              )
            }
          >
            Send for approval
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
