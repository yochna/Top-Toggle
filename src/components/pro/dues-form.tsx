"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { payPlatformDue } from "@/lib/actions/dues";

export function DuesForm() {
  const [ref, setRef] = useState("");
  const { pending, run } = useAction();
  return (
    <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); run(() => payPlatformDue(ref), { onSuccess: () => setRef("") }); }}>
      <Label htmlFor="due-ref">UPI transaction number</Label>
      <div className="flex gap-2">
        <Input id="due-ref" inputMode="numeric" autoComplete="off" maxLength={12} placeholder="12 digits" value={ref} onChange={(e) => setRef(e.target.value.replace(/\D/g, ""))} />
        <Button type="submit" loading={pending} disabled={ref.length !== 12}>I&apos;ve paid</Button>
      </div>
      <p className="text-xs text-muted-foreground">Your UPI app shows it on the payment&apos;s details, as UPI transaction ID, UTR or Ref No.</p>
    </form>
  );
}
