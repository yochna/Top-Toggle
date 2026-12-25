"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { useAction } from "@/lib/use-action";
import { requestPhoneChange } from "@/lib/actions/pro";

/** Shown only while the Pro has a job: then the number changes only after our team has checked it is them. */
export function PhoneChangeRequest() {
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { pending, run } = useAction();
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setErrors({}); void run(async () => { const r = await requestPhoneChange({ phone, reason }); if (!r.ok) setErrors(r.fieldErrors ?? {}); return r; }); }}>
      <div className="space-y-1.5"><Label htmlFor="pc-phone">New number</Label><Input id="pc-phone" inputMode="tel" autoComplete="tel" placeholder="98XXXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={!!errors.phone} /><FieldError message={errors.phone} /></div>
      <div className="space-y-1.5"><Label htmlFor="pc-reason">Why now?</Label><Input id="pc-reason" maxLength={300} placeholder="e.g. My phone was stolen" value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!errors.reason} /><FieldError message={errors.reason} /></div>
      <Button type="submit" variant="outline" loading={pending} disabled={!phone.trim() || reason.trim().length < 5}>Ask our team to change it</Button>
    </form>
  );
}
