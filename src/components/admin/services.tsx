"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { ArrowDown, ArrowUp, Camera, Clock, Pencil, Plus, Siren, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Icon, SERVICE_ICON_NAMES } from "@/components/icons";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { categorySchema, subcategorySchema } from "@/lib/validation/services";
import {
  createCategory,
  createSubcategory,
  moveService,
  setCategoryFlag,
  setSubcategoryActive,
  updateCategory,
  updateSubcategory,
} from "@/app/admin/services/actions";

export type CategoryRow = {
  id: string;
  name: string;
  description: string | null;
  icon: string;
  estimatedDurationMinutes: number;
  allowUrgent: boolean;
  allowEmergency: boolean;
  requiresPhoto: boolean;
  residentVisible: boolean;
  isActive: boolean;
  subcategories: number;
};

export function CategoryDialog({ category, trigger }: { category?: CategoryRow; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof categorySchema>>({
    resolver: zodResolver(categorySchema),
    defaultValues: {
      name: category?.name ?? "",
      description: category?.description ?? "",
      icon: (category?.icon as (typeof SERVICE_ICON_NAMES)[number]) ?? "wrench",
      estimatedDurationMinutes: category?.estimatedDurationMinutes ?? 60,
      allowUrgent: category?.allowUrgent ?? true,
      allowEmergency: category?.allowEmergency ?? false,
      requiresPhoto: category?.requiresPhoto ?? false,
      residentVisible: category?.residentVisible ?? true,
    },
  });
  const e = form.formState.errors;
  const icon = form.watch("icon");
  const toggles = [
    ["allowUrgent", "Residents can mark as urgent"],
    ["allowEmergency", "Allow emergency requests"],
    ["requiresPhoto", "Photo required when booking"],
    ["residentVisible", "Residents can book this themselves"],
  ] as const;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button><Plus />Add service</Button>}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{category ? `Edit ${category.name}` : "Add service"}</DialogTitle>
          <DialogDescription>Services are what residents choose when they raise a request.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={form.handleSubmit((v) => run(() => (category ? updateCategory(category.id, v) : createCategory(v)), { form, onSuccess: () => { setOpen(false); if (!category) form.reset(); } }))}
        >
          <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
            <div className="space-y-1.5"><Label htmlFor="c-name">Name</Label><Input id="c-name" {...form.register("name")} /><FieldError message={e.name?.message} /></div>
            <div className="space-y-1.5"><Label htmlFor="c-dur">Usual time (min)</Label><Input id="c-dur" type="number" step={15} {...form.register("estimatedDurationMinutes")} /><FieldError message={e.estimatedDurationMinutes?.message} /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="c-desc">Short description</Label><Textarea id="c-desc" rows={2} {...form.register("description")} /></div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Icon</legend>
            <div className="flex flex-wrap gap-2">
              {SERVICE_ICON_NAMES.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={n}
                  aria-pressed={icon === n}
                  onClick={() => form.setValue("icon", n)}
                  className={cn("flex h-10 w-10 items-center justify-center rounded-lg border", icon === n ? "border-primary bg-secondary text-secondary-foreground" : "hover:bg-muted")}
                >
                  <Icon name={n} className="h-5 w-5" />
                </button>
              ))}
            </div>
          </fieldset>
          <div className="divide-y rounded-lg border">
            {toggles.map(([k, label]) => (
              <label key={k} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                {label}
                <Switch checked={!!form.watch(k)} onCheckedChange={(c) => form.setValue(k, c)} />
              </label>
            ))}
          </div>
          <DialogFooter><Button type="submit" loading={pending}>{category ? "Save" : "Add service"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MoveButtons({ kind, id, first, last }: { kind: "category" | "subcategory"; id: string; first: boolean; last: boolean }) {
  const { pending, run } = useAction();
  return (
    <div className="flex flex-col">
      <button className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30" disabled={first || pending} aria-label="Move up" onClick={() => run(() => moveService(kind, id, -1))}><ArrowUp className="h-3.5 w-3.5" /></button>
      <button className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30" disabled={last || pending} aria-label="Move down" onClick={() => run(() => moveService(kind, id, 1))}><ArrowDown className="h-3.5 w-3.5" /></button>
    </div>
  );
}

function FlagSwitch({ id, flag, value, label }: { id: string; flag: "is_active" | "resident_visible"; value: boolean; label: string }) {
  const { pending, run } = useAction();
  return <Switch checked={value} disabled={pending} aria-label={label} onCheckedChange={(c) => run(() => setCategoryFlag(id, flag, c))} />;
}

export function CategoryList({ categories }: { categories: CategoryRow[] }) {
  return (
    <ul className="divide-y rounded-xl border bg-card shadow-card">
      {categories.map((c, i) => (
        <li key={c.id} className={cn("flex items-center gap-3 px-4 py-3", !c.isActive && "opacity-60")}>
          <MoveButtons kind="category" id={c.id} first={i === 0} last={i === categories.length - 1} />
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground"><Icon name={c.icon} className="h-5 w-5" /></span>
          <Link href={`/admin/services/${c.id}`} className="min-w-0 flex-1 hover:underline">
            <div className="font-medium">{c.name}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span>{c.subcategories} issue types</span>
              <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" />{c.estimatedDurationMinutes} min</span>
              {c.allowUrgent && <span className="inline-flex items-center gap-1"><Zap className="h-3 w-3" />Urgent</span>}
              {c.allowEmergency && <span className="inline-flex items-center gap-1 text-red-700"><Siren className="h-3 w-3" />Emergency</span>}
              {c.requiresPhoto && <span className="inline-flex items-center gap-1"><Camera className="h-3 w-3" />Photo</span>}
              {!c.residentVisible && <Badge tone="amber">Staff only</Badge>}
            </div>
          </Link>
          <CategoryDialog category={c} trigger={<Button variant="ghost" size="icon" aria-label={`Edit ${c.name}`}><Pencil /></Button>} />
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="hidden sm:inline">{c.isActive ? "On" : "Off"}</span>
            <FlagSwitch id={c.id} flag="is_active" value={c.isActive} label={`${c.name} offered`} />
          </label>
        </li>
      ))}
    </ul>
  );
}

export type SubRow = { id: string; name: string; description: string | null; isActive: boolean; isOther: boolean };

function SubDialog({ categoryId, sub, trigger }: { categoryId: string; sub?: SubRow; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof subcategorySchema>>({ resolver: zodResolver(subcategorySchema), defaultValues: { name: sub?.name ?? "", description: sub?.description ?? "" } });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button><Plus />Add issue type</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{sub ? "Edit issue type" : "Add issue type"}</DialogTitle></DialogHeader>
        <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => run(() => (sub ? updateSubcategory(sub.id, v) : createSubcategory(categoryId, v)), { form, onSuccess: () => { setOpen(false); if (!sub) form.reset(); } }))}>
          <div className="space-y-1.5"><Label htmlFor="s-name">Name</Label><Input id="s-name" placeholder="e.g. Fan not working" {...form.register("name")} /><FieldError message={form.formState.errors.name?.message} /></div>
          <div className="space-y-1.5"><Label htmlFor="s-desc">Hint for residents</Label><Input id="s-desc" {...form.register("description")} /></div>
          <DialogFooter><Button type="submit" loading={pending}>{sub ? "Save" : "Add"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SubActive({ sub }: { sub: SubRow }) {
  const { pending, run } = useAction();
  return <Switch checked={sub.isActive} disabled={pending} aria-label={`${sub.name} offered`} onCheckedChange={(c) => run(() => setSubcategoryActive(sub.id, c))} />;
}

export function SubcategoryList({ categoryId, subs }: { categoryId: string; subs: SubRow[] }) {
  const movable = subs.filter((s) => !s.isOther);
  return (
    <div className="space-y-4">
      <SubDialog categoryId={categoryId} />
      <ul className="divide-y rounded-xl border bg-card shadow-card">
        {subs.map((s) => {
          const idx = movable.findIndex((m) => m.id === s.id);
          return (
            <li key={s.id} className={cn("flex items-center gap-3 px-4 py-3", !s.isActive && "opacity-60")}>
              {s.isOther ? <span className="w-[22px]" /> : <MoveButtons kind="subcategory" id={s.id} first={idx === 0} last={idx === movable.length - 1} />}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-medium">{s.name}{s.isOther && <Badge tone="outline">Catch-all</Badge>}</div>
                {s.description && <div className="text-xs text-muted-foreground">{s.description}</div>}
              </div>
              {!s.isOther && <SubDialog categoryId={categoryId} sub={s} trigger={<Button variant="ghost" size="icon" aria-label={`Edit ${s.name}`}><Pencil /></Button>} />}
              <SubActive sub={s} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
