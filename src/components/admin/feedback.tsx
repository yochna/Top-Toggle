"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { handleReview, updateFeedback } from "@/lib/actions/admin";
import { ReasonDialog } from "./booking-review";

export function FeedbackUpdate({ id, status, notes, resolution, account }: { id: string; status: string; notes: string | null; resolution: string | null; account: boolean }) {
  const [v, setV] = useState({ status, notes: notes ?? "", resolution: resolution ?? "" });
  const { pending, run } = useAction();
  return (
    <div className="space-y-3">
      <div className="space-y-1.5"><Label htmlFor={`fs-${id}`}>Status</Label>
        <NativeSelect id={`fs-${id}`} value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}><option value="pending">New</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option></NativeSelect></div>
      <div className="space-y-1.5"><Label htmlFor={`fn-${id}`}>Notes for our team</Label><Textarea id={`fn-${id}`} rows={2} maxLength={2000} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></div>
      <div className="space-y-1.5"><Label htmlFor={`fr-${id}`}>What was done</Label><Textarea id={`fr-${id}`} rows={2} maxLength={1000} value={v.resolution} onChange={(e) => setV({ ...v, resolution: e.target.value })} />
        <p className="text-xs text-muted-foreground">{account ? "The sender gets this as a notification when you mark it resolved." : "The sender had no account. If they left a contact, reply to them yourself."}</p></div>
      <Button size="sm" loading={pending} disabled={v.status === "resolved" && v.resolution.trim().length < 5} onClick={() => run(() => updateFeedback({ id, ...v }))}>Save</Button>
    </div>
  );
}

export const HandleReview = ({ id }: { id: string }) => (
  <ReasonDialog size="sm" label="Mark handled" title="What did you do about it?" desc="Only our team sees this." placeholder="For example: called the customer and spoke to the Pro" min={3} action={(note) => handleReview(id, note)} />
);
