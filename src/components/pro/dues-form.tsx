"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useAction } from "@/lib/use-action";
import { payPlatformDue } from "@/lib/actions/dues";

export type DueOption = { ahead: boolean; title: string; hint: string; pay: React.ReactNode };

/** Pay, then report the payment's number. With two options the Pro picks one first. */
export function DuesForm({ options }: { options: DueOption[] }) {
  const [picked, setPicked] = useState(0);
  const [ref, setRef] = useState("");
  const { pending, run } = useAction();
  const o = options[picked] ?? options[0];
  return (
    <div className="space-y-4">
      {options.length > 1 && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="How much to pay">
          {options.map((x, i) => (
            <button key={x.title} type="button" role="radio" aria-checked={i === picked} onClick={() => setPicked(i)}
              className={cn("rounded-xl border bg-card p-3 text-left transition-colors", i === picked ? "border-primary ring-1 ring-primary" : "hover:border-primary/40")}>
              <span className="block font-semibold">{x.title}</span>
              <span className="block text-xs text-muted-foreground">{x.hint}</span>
            </button>
          ))}
        </div>
      )}
      <div className="rounded-xl bg-card p-4">{o.pay}</div>
      <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); run(() => payPlatformDue(ref, o.ahead), { onSuccess: () => { setRef(""); setPicked(0); } }); }}>
        <Label htmlFor="due-ref">After paying, enter the UPI transaction number</Label>
        <div className="flex gap-2">
          <Input id="due-ref" inputMode="numeric" autoComplete="off" maxLength={12} placeholder="12 digits" value={ref} onChange={(e) => setRef(e.target.value.replace(/\D/g, ""))} />
          <Button type="submit" loading={pending} disabled={ref.length !== 12}>I&apos;ve paid</Button>
        </div>
        <p className="text-xs text-muted-foreground">Your UPI app shows it on the payment&apos;s details, as UPI transaction ID, UTR or Ref No.</p>
      </form>
    </div>
  );
}
