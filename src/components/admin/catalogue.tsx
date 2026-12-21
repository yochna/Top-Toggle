"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";

import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Icon, SERVICE_ICON_NAMES } from "@/components/icons";
import { useAction } from "@/lib/use-action";
import { removeIssuePrice, saveArea, saveCategory, savePricing, saveSubcategory } from "@/lib/actions/admin";
import { PRICING_HELP, PRICING_LABEL, PRICING_TYPES, type PricingType } from "@/lib/validation/services";

export type CategoryValues = { id?: string; name: string; description: string; icon: string; displayOrder: number; estimatedDurationMinutes: number; allowEmergency: boolean; isActive: boolean };

function Toggle({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id}>{label}</Label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

export function CategoryDialog({ initial }: { initial?: CategoryValues }) {
  const blank: CategoryValues = { name: "", description: "", icon: "wrench", displayOrder: 0, estimatedDurationMinutes: 60, allowEmergency: false, isActive: true };
  const [v, setV] = useState<CategoryValues>(initial ?? blank);
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  const set = <K extends keyof CategoryValues>(k: K, val: CategoryValues[K]) => setV((p) => ({ ...p, [k]: val }));
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setV(initial ?? blank); }}>
      <DialogTrigger asChild>{initial ? <Button size="sm" variant="ghost"><Pencil />Edit</Button> : <Button><Plus />Add service</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{initial ? `Edit ${initial.name}` : "Add a service"}</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="space-y-1.5"><Label htmlFor="cat-name">Name</Label><Input id="cat-name" value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={60} /></div>
          <div className="space-y-1.5"><Label htmlFor="cat-desc">Short description</Label><Textarea id="cat-desc" rows={2} value={v.description} onChange={(e) => set("description", e.target.value)} maxLength={300} /></div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="cat-icon">Icon</Label>
              <NativeSelect id="cat-icon" value={v.icon} onChange={(e) => set("icon", e.target.value)}>{SERVICE_ICON_NAMES.map((i) => <option key={i} value={i}>{i}</option>)}</NativeSelect>
            </div>
            <div className="space-y-1.5"><Label htmlFor="cat-dur">Minutes</Label><Input id="cat-dur" type="number" min={15} max={600} value={v.estimatedDurationMinutes} onChange={(e) => set("estimatedDurationMinutes", Number(e.target.value))} /></div>
            <div className="space-y-1.5"><Label htmlFor="cat-order">Order</Label><Input id="cat-order" type="number" min={0} max={999} value={v.displayOrder} onChange={(e) => set("displayOrder", Number(e.target.value))} /></div>
          </div>
          <Toggle id="cat-emg" label="Offer emergency requests" checked={v.allowEmergency} onChange={(b) => set("allowEmergency", b)} />
          <Toggle id="cat-active" label="Visible to customers" checked={v.isActive} onChange={(b) => set("isActive", b)} />
        </div>
        <DialogFooter><Button loading={pending} onClick={() => run(() => saveCategory({ ...v, id: v.id ?? null }), { onSuccess: () => setOpen(false) })}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function IssueRow({ categoryId, sub }: { categoryId: string; sub: { id: string; name: string; isOther: boolean; isActive: boolean } }) {
  const { pending, run } = useAction();
  return (
    <Switch aria-label={`${sub.name} visible`} checked={sub.isActive} disabled={pending}
      onCheckedChange={(on) => run(() => saveSubcategory({ id: sub.id, categoryId, name: sub.name, isOther: sub.isOther, isActive: on }))} />
  );
}

export function AddIssue({ categoryId }: { categoryId: string }) {
  const [name, setName] = useState("");
  const { pending, run } = useAction();
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => saveSubcategory({ categoryId, name, isOther: false, isActive: true }), { onSuccess: () => setName("") }); }}>
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New issue type" maxLength={80} aria-label="New issue type" className="h-9" />
      <Button size="sm" variant="outline" type="submit" disabled={name.trim().length < 2} loading={pending}>Add</Button>
    </form>
  );
}

export function PriceDialog({ categoryId, subcategoryId, label, current }: { categoryId: string; subcategoryId?: string | null; label: string; current?: { pricingType: PricingType; amount: number; notes: string | null } | null }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<PricingType>(current?.pricingType ?? "inspection");
  const [amount, setAmount] = useState(String(current?.amount ?? ""));
  const [notes, setNotes] = useState(current?.notes ?? "");
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline">{current ? "Change price" : "Set price"}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Price · {label}</DialogTitle><DialogDescription>New jobs use the new price. Jobs already posted keep the price they were posted with.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="price-type">Type</Label>
            <NativeSelect id="price-type" value={type} onChange={(e) => { setType(e.target.value as PricingType); if (e.target.value === "free") setAmount("0"); }}>
              {PRICING_TYPES.map((t) => <option key={t} value={t}>{PRICING_LABEL[t]}</option>)}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">{PRICING_HELP[type]}</p>
          </div>
          <div className="space-y-1.5"><Label htmlFor="price-amt">Amount (₹)</Label><Input id="price-amt" type="number" min={0} step="1" disabled={type === "free"} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="price-notes">Note shown to staff (optional)</Label><Input id="price-notes" maxLength={200} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>
        <DialogFooter className="gap-2">
          {current && subcategoryId && <Button variant="ghost" onClick={() => run(() => removeIssuePrice(categoryId, subcategoryId), { onSuccess: () => setOpen(false) })}>Use service price</Button>}
          <Button loading={pending} onClick={() => run(() => savePricing({ categoryId, subcategoryId: subcategoryId ?? null, pricingType: type, amount: amount || 0, notes }), { onSuccess: () => setOpen(false) })}>Save price</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CategoryIcon({ name }: { name: string }) {
  return <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-mint text-brand-deep"><Icon name={name} className="h-4 w-4" /></span>;
}

export function AreaForm({ initial }: { initial?: { pincode: string; areaName: string; city: string; state: string; isActive: boolean } }) {
  const blank = { pincode: "", areaName: "", city: "", state: "", isActive: true };
  const [v, setV] = useState(initial ?? blank);
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setV(initial ?? blank); }}>
      <DialogTrigger asChild>{initial ? <Button size="sm" variant="ghost"><Pencil />Edit</Button> : <Button><Plus />Add pincode</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{initial ? `Pincode ${initial.pincode}` : "Add a service pincode"}</DialogTitle><DialogDescription>Customers can request repairs only from active pincodes.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5"><Label htmlFor="ar-pin">Pincode</Label><Input id="ar-pin" inputMode="numeric" maxLength={6} disabled={!!initial} value={v.pincode} onChange={(e) => setV({ ...v, pincode: e.target.value.replace(/\D/g, "") })} /></div>
          <div className="space-y-1.5"><Label htmlFor="ar-name">Area</Label><Input id="ar-name" value={v.areaName} onChange={(e) => setV({ ...v, areaName: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="ar-city">City</Label><Input id="ar-city" value={v.city} onChange={(e) => setV({ ...v, city: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="ar-state">State</Label><Input id="ar-state" value={v.state} onChange={(e) => setV({ ...v, state: e.target.value })} /></div>
          <div className="col-span-2"><Toggle id="ar-active" label="Taking jobs" checked={v.isActive} onChange={(b) => setV({ ...v, isActive: b })} /></div>
        </div>
        <DialogFooter><Button loading={pending} onClick={() => run(() => saveArea(v), { onSuccess: () => setOpen(false) })}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

