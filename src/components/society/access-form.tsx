"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { useAction } from "@/lib/use-action";
import { requestSocietyAccess } from "@/lib/actions/societies";

type Values = { society: string; name: string; area: string; city: string; pincode: string; contactName: string; position: string; phone: string };

/** One form: which society, and who is asking. Our team says yes or no. */
export function SocietyAccessForm({ societies, name, phone }: { societies: { id: string; name: string; area: string }[]; name: string; phone: string }) {
  const [v, setV] = useState<Values>({ society: societies.length ? "" : "new", name: "", area: "", city: "Pune", pincode: "", contactName: name, position: "", phone });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { pending, run } = useAction();
  const field = (k: keyof Values, label: string, rest: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`sa-${k}`}>{label}</Label>
      <Input id={`sa-${k}`} value={v[k]} onChange={(e) => setV((p) => ({ ...p, [k]: e.target.value }))} aria-invalid={!!errors[k]} {...rest} />
      <FieldError message={errors[k]} />
    </div>
  );
  return (
    <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); setErrors({}); run(async () => { const r = await requestSocietyAccess(v); if (!r.ok) setErrors(r.fieldErrors ?? {}); return r; }); }}>
      {societies.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor="sa-society">Your society</Label>
          <select id="sa-society" value={v.society} onChange={(e) => setV((p) => ({ ...p, society: e.target.value }))} aria-invalid={!!errors.society} className="h-12 w-full rounded-xl border bg-card px-3 text-base">
            <option value="">Choose your society</option>
            {societies.map((s) => <option key={s.id} value={s.id}>{s.name}, {s.area}</option>)}
            <option value="new">My society isn&apos;t in this list</option>
          </select>
          <FieldError message={errors.society} />
        </div>
      )}
      {v.society === "new" && (
        <>
          {field("name", "Society name", { maxLength: 120 })}
          {field("area", "Area", { maxLength: 120 })}
          <div className="grid grid-cols-2 gap-3">{field("city", "City", { maxLength: 80 })}{field("pincode", "Pincode", { inputMode: "numeric", maxLength: 6 })}</div>
        </>
      )}
      {field("contactName", "Your name", { autoComplete: "name", maxLength: 120 })}
      {field("position", "Your role in the society", { placeholder: "Secretary, chairperson, manager…", maxLength: 80 })}
      {field("phone", "Mobile number", { type: "tel", inputMode: "tel", autoComplete: "tel", maxLength: 16 })}
      <Button type="submit" size="lg" className="w-full" loading={pending}>Ask for access</Button>
      <p className="text-sm text-muted-foreground">We may call this number to check that you manage the society.</p>
    </form>
  );
}
