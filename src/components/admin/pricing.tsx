"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/icons";
import { useAction } from "@/lib/use-action";
import { cn, formatINR } from "@/lib/utils";
import { PRICING_HELP, PRICING_LABEL, PRICING_TYPES, pricingSchema, type PricingType } from "@/lib/validation/services";
import { clearPricing, setPricing } from "@/app/admin/pricing/actions";

export type Price = { pricingType: PricingType; amount: number; unitLabel: string | null; notes: string | null };
export type PricingSub = { id: string; name: string; price: Price | null };
export type PricingCategory = { id: string; name: string; icon: string; isActive: boolean; price: Price | null; subs: PricingSub[] };

export function priceText(p: Price | null) {
  if (!p) return null;
  switch (p.pricingType) {
    case "free":
      return "Free";
    case "quotation":
      return `Quote after visit · visit ${formatINR(p.amount)}`;
    case "labour":
      return `${formatINR(p.amount)} ${p.unitLabel ?? "per hour"}`;
    case "inspection":
      return `Inspection ${formatINR(p.amount)}`;
    default:
      return formatINR(p.amount);
  }
}

function PriceDialog({ target, name, price, fallback }: { target: { kind: "category" | "subcategory"; id: string }; name: string; price: Price | null; fallback?: Price | null }) {
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof pricingSchema>>({
    resolver: zodResolver(pricingSchema),
    defaultValues: { pricingType: price?.pricingType ?? "fixed", amount: price?.amount ?? 0, unitLabel: price?.unitLabel ?? "", notes: price?.notes ?? "" },
  });
  const type = form.watch("pricingType") as PricingType;
  const e = form.formState.errors;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={price ? "ghost" : "outline"} size="sm" aria-label={`Set price for ${name}`}>{price ? "Change" : target.kind === "subcategory" ? "Override" : "Set price"}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Price · {name}</DialogTitle>
          <DialogDescription>
            {target.kind === "subcategory" ? `Overrides the service price${fallback ? ` (${priceText(fallback)})` : ""} for this issue type.` : "Shown to residents before they book. Final amounts come from the technician's estimate."}
          </DialogDescription>
        </DialogHeader>
        <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => run(() => setPricing(target, v), { form, onSuccess: () => setOpen(false) }))}>
          <div className="space-y-1.5">
            <Label htmlFor="p-type">Pricing</Label>
            <NativeSelect id="p-type" {...form.register("pricingType", { onChange: (ev) => ev.target.value === "free" && form.setValue("amount", 0) })}>
              {PRICING_TYPES.map((t) => <option key={t} value={t}>{PRICING_LABEL[t]}</option>)}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">{PRICING_HELP[type]}</p>
          </div>
          {type !== "free" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="p-amt">{type === "quotation" ? "Visit charge (₹)" : "Amount (₹)"}</Label>
                <Input id="p-amt" type="number" min={0} step="1" inputMode="decimal" {...form.register("amount")} />
                <FieldError message={e.amount?.message} />
              </div>
              {type === "labour" && (
                <div className="space-y-1.5">
                  <Label htmlFor="p-unit">Unit</Label>
                  <Input id="p-unit" placeholder="per hour" {...form.register("unitLabel")} />
                </div>
              )}
            </div>
          )}
          <div className="space-y-1.5"><Label htmlFor="p-notes">Note for residents</Label><Input id="p-notes" placeholder="e.g. Spare parts charged extra" {...form.register("notes")} /></div>
          <DialogFooter className="gap-2">
            {price && (
              <Button type="button" variant="ghost" className="text-destructive" disabled={pending} onClick={() => run(() => clearPricing(target), { onSuccess: () => setOpen(false) })}>
                {target.kind === "subcategory" ? "Remove override" : "Remove price"}
              </Button>
            )}
            <Button type="submit" loading={pending}>Save price</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PricingList({ categories }: { categories: PricingCategory[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <ul className="divide-y rounded-xl border bg-card shadow-card">
      {categories.map((c) => {
        const expanded = openId === c.id;
        const overrides = c.subs.filter((s) => s.price).length;
        return (
          <li key={c.id} className={cn(!c.isActive && "opacity-60")}>
            <div className="flex items-center gap-3 px-4 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground"><Icon name={c.icon} className="h-4 w-4" /></span>
              <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setOpenId(expanded ? null : c.id)} aria-expanded={expanded}>
                <div className="min-w-0">
                  <div className="font-medium">{c.name}</div>
                  <div className="text-xs text-muted-foreground">{overrides ? `${overrides} issue-type override${overrides === 1 ? "" : "s"}` : "Same price for all issue types"}</div>
                </div>
                <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} />
              </button>
              {c.price ? <span className="text-sm font-medium tabular" data-testid={`price-${c.name}`}>{priceText(c.price)}</span> : <Badge tone="amber">Not set</Badge>}
              <PriceDialog target={{ kind: "category", id: c.id }} name={c.name} price={c.price} />
            </div>
            {expanded && (
              <ul className="divide-y border-t bg-background/60">
                {c.subs.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 py-2 pl-16 pr-4 text-sm">
                    <span className="flex-1">{s.name}</span>
                    <span className={cn("tabular", !s.price && "text-muted-foreground")}>{s.price ? priceText(s.price) : c.price ? `Uses ${priceText(c.price)}` : "—"}</span>
                    <PriceDialog target={{ kind: "subcategory", id: s.id }} name={s.name} price={s.price} fallback={c.price} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
