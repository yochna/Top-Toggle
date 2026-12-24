"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { useAction } from "@/lib/use-action";
import { resolveVisitFee } from "@/lib/actions/visits";

const ACTIONS = {
  confirm: { label: "Confirm visit", desc: "The Pro did arrive. The customer owes the charge and the Pro earns their share." },
  waive: { label: "Remove charge", desc: "For a charge that hasn't been paid. The customer owes nothing for this visit and the Pro earns nothing." },
  refund: { label: "Record refund", desc: "For a charge paid in cash or UPI that you have already handed back. If the customer paid online, use Refund online on the job instead." },
};
type Action = keyof typeof ACTIONS;

export function VisitFeeDecision({ feeId, status, canReopen }: { feeId: string; status: string; canReopen: boolean }) {
  const [action, setAction] = useState<Action | null>(null);
  const [note, setNote] = useState("");
  const [reopen, setReopen] = useState(false);
  const { pending, run } = useAction();
  const available: Action[] = status === "confirmed" ? ["waive", "refund"] : ["confirm", "waive", "refund"];
  return (
    <div className="flex flex-wrap gap-2">
      {available.map((k) => <Button key={k} size="sm" variant={k === "confirm" ? "default" : "outline"} onClick={() => { setNote(""); setReopen(false); setAction(k); }}>{ACTIONS[k].label}</Button>)}
      <Dialog open={!!action} onOpenChange={(o) => !o && setAction(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{action && ACTIONS[action].label}</DialogTitle><DialogDescription>{action && ACTIONS[action].desc}</DialogDescription></DialogHeader>
          <Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason. The customer and the Pro both see this." aria-label="Reason" />
          {action === "waive" && canReopen && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={reopen} onChange={(e) => setReopen(e.target.checked)} />Nobody came: take the job off this Pro so our team can choose another</label>}
          <DialogFooter><Button loading={pending} disabled={note.trim().length < 3} onClick={() => action && run(() => resolveVisitFee({ feeId, action, note, reopen }), { onSuccess: () => setAction(null) })}>{action && ACTIONS[action].label}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
