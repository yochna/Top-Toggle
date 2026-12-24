"use client";

import { useState } from "react";
import { Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { applyToSociety, declineSocietyInvite } from "@/lib/actions/societies";

export function ApplyToSociety({ societies, again }: { societies: { id: string; name: string; area: string }[]; again?: boolean }) {
  const [id, setId] = useState(again ? societies[0].id : "");
  const { pending, run } = useAction();
  const apply = <Button size={again ? "default" : "lg"} variant={again ? "outline" : "default"} loading={pending} disabled={!id} onClick={() => run(() => applyToSociety(id), { onSuccess: () => { if (!again) setId(""); } })}>{again ? "Apply again" : "Send application"}</Button>;
  if (again) return apply;
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="society">Society</Label>
        <NativeSelect id="society" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">Choose a society</option>
          {societies.map((s) => <option key={s.id} value={s.id}>{s.name}, {s.area}</option>)}
        </NativeSelect>
      </div>
      {apply}
    </div>
  );
}

export function InviteCard({ id, name, area }: { id: string; name: string; area: string }) {
  const { pending, run } = useAction();
  return (
    <section className="space-y-3 rounded-2xl border-2 border-brand-spark bg-card p-4">
      <div className="flex gap-3">
        <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
        <div><h2 className="font-semibold">{name} wants to approve you</h2><p className="text-sm text-muted-foreground">{area}. If you accept, the society&apos;s admin can see your profile and documents to check them.</p></div>
      </div>
      <div className="flex gap-2">
        <Button loading={pending} onClick={() => run(() => applyToSociety(id))}>Accept</Button>
        <Button variant="outline" disabled={pending} onClick={() => run(() => declineSocietyInvite(id))}>Decline</Button>
      </div>
    </section>
  );
}
