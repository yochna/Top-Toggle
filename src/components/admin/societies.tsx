"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FieldError } from "@/components/ui/misc";
import { useAction } from "@/lib/use-action";
import { saveCheckItem, saveSociety, setSocietyAdmin } from "@/lib/actions/societies";
import type { AdminSociety, CheckItem } from "@/lib/societies";

type Errors = Record<string, string>;
function Field({ id, label, value, onChange, error, hint, ...rest }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string; hint?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label><Input id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} {...rest} />{hint && <p className="text-xs text-muted-foreground">{hint}</p>}<FieldError message={error} /></div>;
}

export function SocietyDialog({ society }: { society?: AdminSociety }) {
  const blank = { name: society?.name ?? "", area: society?.area ?? "", city: society?.city ?? "Pune", pincode: society?.pincode ?? "", address: society?.address ?? "", active: society?.is_active ?? true };
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(blank);
  const [errors, setErrors] = useState<Errors>({});
  const { pending, run } = useAction();
  const set = (k: keyof typeof v) => (x: string) => setV((p) => ({ ...p, [k]: x }));
  async function save() {
    setErrors({});
    await run(async () => { const r = await saveSociety({ id: society?.id ?? null, ...v }); if (!r.ok) setErrors(r.fieldErrors ?? {}); return r; }, { onSuccess: () => setOpen(false) });
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setV(blank); setErrors({}); } }}>
      <DialogTrigger asChild>{society ? <Button size="sm" variant="outline">Edit</Button> : <Button><Plus />Add a society</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{society ? `Edit ${society.name}` : "Add a society"}</DialogTitle><DialogDescription>Customers see the name when they give their address, and on the Pros it has approved.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field id="so-name" label="Name" value={v.name} onChange={set("name")} error={errors.name} maxLength={120} /></div>
          <Field id="so-area" label="Area" value={v.area} onChange={set("area")} error={errors.area} maxLength={120} />
          <Field id="so-city" label="City" value={v.city} onChange={set("city")} error={errors.city} maxLength={80} />
          <Field id="so-pin" label="Pincode" value={v.pincode} onChange={set("pincode")} error={errors.pincode} inputMode="numeric" maxLength={6} />
          <Field id="so-addr" label="Address (optional)" value={v.address} onChange={set("address")} error={errors.address} maxLength={300} />
        </div>
        <label className="flex items-center justify-between gap-3 text-sm"><span>Active<span className="block text-xs text-muted-foreground">When off, its approvals stop counting, visits its Pros haven&apos;t started come back to you, and Pros can&apos;t apply. Those bookings stay as they are until you decide on each one.</span></span><Switch checked={v.active} onCheckedChange={(b) => setV((p) => ({ ...p, active: b }))} /></label>
        <DialogFooter><Button loading={pending} onClick={save}>Save society</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SocietyAdmins({ society }: { society: AdminSociety }) {
  const [email, setEmail] = useState("");
  const { pending, run } = useAction();
  return (
    <div className="space-y-2">
      {society.admins.map((a) => (
        <p key={a.email} className="flex items-center gap-3 text-sm"><span className="min-w-0 flex-1 truncate">{a.name ? `${a.name}, ` : ""}{a.email}</span><Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => setSocietyAdmin({ societyId: society.id, email: a.email, active: false }))}>Remove</Button></p>
      ))}
      {society.admins.length === 0 && <p className="text-sm text-amber-800">No admin yet, so nobody can approve Pros here.</p>}
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => setSocietyAdmin({ societyId: society.id, email, active: true }), { onSuccess: () => setEmail("") }); }}>
        <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email they signed up with" className="min-w-0 flex-1 basis-48" aria-label={`Add an admin to ${society.name}`} />
        <Button type="submit" variant="outline" loading={pending} disabled={!email.trim()}>Add admin</Button>
      </form>
    </div>
  );
}

export function CheckItemDialog({ item, nextOrder }: { item?: CheckItem; nextOrder?: number }) {
  const blank = { label: item?.label ?? "", help: item?.help ?? "", required: item?.is_required ?? true, active: item?.is_active ?? true, critical: item?.is_critical ?? false };
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(blank);
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setV(blank); }}>
      <DialogTrigger asChild><Button size="sm" variant="outline">{item ? "Edit" : "Add a check"}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{item ? "Edit check" : "Add a check"}</DialogTitle><DialogDescription>Every society admin works through this list. A Pro can be approved only when all required checks have passed. If you add a required check, Pros who are already approved get no new jobs until it is done. Visits they were already given go on.</DialogDescription></DialogHeader>
        <Field id="ci-label" label="Name" value={v.label} onChange={(x) => setV({ ...v, label: x })} maxLength={80} />
        <div className="space-y-1.5"><Label htmlFor="ci-help">What to look at</Label><Textarea id="ci-help" rows={2} maxLength={300} value={v.help} onChange={(e) => setV({ ...v, help: e.target.value })} /></div>
        <label className="flex items-center justify-between text-sm">Required for approval<Switch checked={v.required} onCheckedChange={(b) => setV({ ...v, required: b })} /></label>
        <label className="flex items-center justify-between gap-3 text-sm"><span>About safety or identity<span className="block text-xs text-muted-foreground">Visits already given to a Pro also wait until this has passed.</span></span><Switch checked={v.critical} disabled={item?.key === "identity_document"} onCheckedChange={(b) => setV({ ...v, critical: b })} /></label>
        <label className="flex items-center justify-between text-sm">In use<Switch checked={v.active} onCheckedChange={(b) => setV({ ...v, active: b })} /></label>
        <DialogFooter><Button loading={pending} disabled={v.label.trim().length < 3} onClick={() => run(() => saveCheckItem({ key: item?.key ?? null, ...v, order: item?.display_order ?? nextOrder ?? 100 }), { onSuccess: () => setOpen(false) })}>Save check</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
