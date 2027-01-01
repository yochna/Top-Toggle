"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FieldError } from "@/components/ui/misc";
import { saveAutoApprove } from "@/lib/actions/admin";
import { inr } from "@/lib/bookings";
import { reach } from "@/lib/reach";

/** Only problems with a fixed price: the others can't be approved without a look. */
export type AutoIssue = { id: string; service: string; name: string; price: number };
export type AutoApproveValues = { on: boolean; max: number; knownOnly: boolean; issues: string[] };

export function AutoApproveForm({ initial, issues }: { initial: AutoApproveValues; issues: AutoIssue[] }) {
  const [v, setV] = useState({ ...initial, issues: initial.issues.filter((id) => issues.some((i) => i.id === id)) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const router = useRouter();
  const services = [...new Set(issues.map((i) => i.service))];
  const live = v.issues.filter((id) => issues.find((i) => i.id === id)!.price <= v.max).length;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    start(async () => {
      const r = await reach(() => saveAutoApprove(v));
      if (!r.ok) { setErrors(r.fieldErrors ?? {}); toast.error(Object.values(r.fieldErrors ?? {})[0] ?? r.error); return; }
      toast.success(r.message);
      router.refresh();
    });
  };

  return (
    <form id="auto-approve" onSubmit={submit} className="space-y-5 rounded-xl border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="font-semibold"><Label htmlFor="aa-on" className="text-base font-semibold">Automatic approval</Label></h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Small jobs you choose go straight to a free, society-approved Pro. The customer still pays the visit charge before the Pro sets off.</p></div>
        <Switch id="aa-on" checked={v.on} onCheckedChange={(on) => setV({ ...v, on })} />
      </div>
      <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="aa-max">Highest price (₹)</Label>
          <Input id="aa-max" type="number" min={1} value={String(v.max)} onChange={(e) => setV({ ...v, max: Number(e.target.value) })} aria-invalid={!!errors.max} />
          <FieldError message={errors.max} /></div>
        <div className="flex items-start justify-between gap-3">
          <div><Label htmlFor="aa-known">Only customers we know</Label><p className="text-xs text-muted-foreground">They have had at least one job finished. First bookings wait for your team.</p></div>
          <Switch id="aa-known" checked={v.knownOnly} onCheckedChange={(knownOnly) => setV({ ...v, knownOnly })} />
        </div>
      </div>
      <fieldset className="space-y-3 border-t pt-4">
        <legend className="sr-only">Problems to approve automatically</legend>
        <p className="text-sm font-medium" aria-hidden>Problems to approve automatically</p>
        {!issues.length && <p className="text-sm text-muted-foreground">No problem has a fixed price yet. Set one under Services &amp; pricing first.</p>}
        {services.map((s) => (
          <div key={s}>
            <p className="text-sm text-muted-foreground">{s}</p>
            <div className="mt-1 grid gap-x-6 sm:grid-cols-2">
              {issues.filter((i) => i.service === s).map((i) => (
                <label key={i.id} className="flex min-h-11 items-center gap-3 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-primary" checked={v.issues.includes(i.id)}
                    onChange={(e) => { setErrors({}); setV({ ...v, issues: e.target.checked ? [...v.issues, i.id] : v.issues.filter((x) => x !== i.id) }); }} />
                  <span className="flex-1">{i.name}</span>
                  <span className="text-muted-foreground">{inr(i.price)}{i.price > v.max ? ", over your limit" : ""}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
        <FieldError message={errors.issues} />
      </fieldset>
      <p className="text-sm text-muted-foreground">Your team still decides on urgent visits, anything that sounds dangerous, descriptions in another script, customers with an unpaid visit or an open complaint, and every change of time.</p>
      <div className="flex flex-wrap items-center gap-3"><Button type="submit" loading={pending}>Save automatic approval</Button>
        {v.on && <p className="text-sm text-muted-foreground">{live} problem{live === 1 ? "" : "s"} within your limit</p>}</div>
    </form>
  );
}
