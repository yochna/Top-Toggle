"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { decideSocietyAccess } from "@/lib/actions/societies";

/** Yes or no to someone who asked to be a society's admin. */
export function AccessDecision({ id, name, society }: { id: string; name: string; society: string }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, run } = useAction();
  if (rejecting) return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run(() => decideSocietyAccess({ id, approve: false, reason })); }}>
      <Label htmlFor={`why-${id}`}>Why not? They will see this.</Label>
      <Textarea id={`why-${id}`} rows={2} maxLength={300} required value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex flex-wrap gap-2"><Button type="submit" variant="destructive" loading={pending} disabled={reason.trim().length < 3}>Reject request</Button><Button type="button" variant="ghost" onClick={() => setRejecting(false)}>Back</Button></div>
    </form>
  );
  return (
    <div className="flex flex-wrap gap-2">
      <Button loading={pending} aria-label={`Approve ${name} for ${society}`} onClick={() => run(() => decideSocietyAccess({ id, approve: true }))}>Approve</Button>
      <Button variant="outline" disabled={pending} aria-label={`Reject ${name} for ${society}`} onClick={() => setRejecting(true)}>Reject</Button>
    </div>
  );
}
