"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import type { ColumnDef } from "@tanstack/react-table";
import { Building2, Layers, Plus, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { DataTable } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { useAction } from "@/lib/use-action";
import { apartmentNumber, apartmentSchema, buildingSchema, generateApartmentsSchema } from "@/lib/validation/structure";
import {
  archiveBuilding,
  createApartment,
  createBuilding,
  generateApartments,
  setApartmentOccupied,
  updateBuilding,
} from "@/app/admin/buildings/actions";

export type TowerCard = { id: string; name: string; code: string | null; floors: number; flats: number; residents: number };

export function BuildingDialog({ building, trigger }: { building?: { id: string; name: string; code: string | null }; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof buildingSchema>>({
    resolver: zodResolver(buildingSchema),
    defaultValues: { name: building?.name ?? "", code: building?.code ?? "" },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button><Plus />Add tower</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{building ? "Edit tower" : "Add tower"}</DialogTitle>
          <DialogDescription>Towers, wings or blocks — whatever your society calls them.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={form.handleSubmit((v) =>
            run(() => (building ? updateBuilding(building.id, v) : createBuilding(v)), {
              form,
              onSuccess: () => {
                setOpen(false);
                if (!building) form.reset();
              },
            }),
          )}
        >
          <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
            <div className="space-y-1.5">
              <Label htmlFor="b-name">Name</Label>
              <Input id="b-name" placeholder="Tower A" aria-invalid={!!form.formState.errors.name} {...form.register("name")} />
              <FieldError message={form.formState.errors.name?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="b-code">Short code</Label>
              <Input id="b-code" placeholder="A" className="uppercase" {...form.register("code")} />
              <FieldError message={form.formState.errors.code?.message} />
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" loading={pending}>{building ? "Save" : "Add tower"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TowerGrid({ towers }: { towers: TowerCard[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {towers.map((t) => (
        <li key={t.id}>
          <Link href={`/admin/buildings/${t.id}`} className="block rounded-xl border bg-card p-5 shadow-card transition-colors hover:border-primary/40">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary text-secondary-foreground"><Building2 className="h-5 w-5" /></span>
              <div className="min-w-0">
                <div className="truncate font-semibold">{t.name}</div>
                {t.code && <div className="text-xs text-muted-foreground">Code {t.code}</div>}
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[["Floors", t.floors], ["Flats", t.flats], ["Residents", t.residents]].map(([k, v]) => (
                <div key={k as string} className="rounded-lg bg-background py-2">
                  <dt className="text-[11px] text-muted-foreground">{k}</dt>
                  <dd className="tabular font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function GenerateFlatsDialog({ buildingId, towerCode }: { buildingId: string; towerCode: string }) {
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof generateApartmentsSchema>>({
    resolver: zodResolver(generateApartmentsSchema),
    defaultValues: { floorFrom: 1, floorTo: 10, unitsPerFloor: 4, pattern: "{T}-{F}{U}" },
  });
  const v = form.watch();
  const preview = (() => {
    const from = Number(v.floorFrom), to = Number(v.floorTo), units = Number(v.unitsPerFloor);
    if (!Number.isFinite(from) || !Number.isFinite(to) || !units || !v.pattern) return "";
    const first = apartmentNumber(String(v.pattern), towerCode, from, 1);
    const last = apartmentNumber(String(v.pattern), towerCode, to, units);
    return `${first} … ${last} · ${Math.max(0, (to - from + 1) * units)} flats`;
  })();
  const e = form.formState.errors;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Wand2 />Generate flats</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Generate flats</DialogTitle>
          <DialogDescription>Creates floors and flat numbers in one go. Existing flats are left untouched.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={form.handleSubmit((vals) => run(() => generateApartments(buildingId, vals), { form, onSuccess: () => setOpen(false) }))}
        >
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5"><Label htmlFor="ff">First floor</Label><Input id="ff" type="number" {...form.register("floorFrom")} /><FieldError message={e.floorFrom?.message} /></div>
            <div className="space-y-1.5"><Label htmlFor="ft">Last floor</Label><Input id="ft" type="number" {...form.register("floorTo")} /><FieldError message={e.floorTo?.message} /></div>
            <div className="space-y-1.5"><Label htmlFor="uf">Flats / floor</Label><Input id="uf" type="number" {...form.register("unitsPerFloor")} /><FieldError message={e.unitsPerFloor?.message} /></div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pat">Numbering pattern</Label>
            <Input id="pat" className="font-mono" {...form.register("pattern")} />
            <p className="text-xs text-muted-foreground">{"{T}"} tower code · {"{F}"} floor (G for ground) · {"{U}"} flat 01, 02… · {"{u}"} flat 1, 2…</p>
            <FieldError message={e.pattern?.message} />
          </div>
          {preview && <div className="rounded-lg bg-background px-3 py-2 font-mono text-sm">{preview}</div>}
          <DialogFooter><Button type="submit" loading={pending}>Generate</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AddFlatDialog({ buildingId }: { buildingId: string }) {
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof apartmentSchema>>({ resolver: zodResolver(apartmentSchema) });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><Plus />Add flat</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Add a flat</DialogTitle></DialogHeader>
        <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => run(() => createApartment(buildingId, v), { form, onSuccess: () => { setOpen(false); form.reset(); } }))}>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="an">Flat number</Label><Input id="an" placeholder="A-1204" {...form.register("number")} /><FieldError message={form.formState.errors.number?.message} /></div>
            <div className="space-y-1.5"><Label htmlFor="fl">Floor</Label><Input id="fl" type="number" placeholder="12" {...form.register("floorLevel")} /></div>
          </div>
          <DialogFooter><Button type="submit" loading={pending}>Add flat</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ArchiveTowerButton({ id }: { id: string }) {
  const { pending, run } = useAction();
  return (
    <Button
      variant="ghost"
      className="text-destructive hover:text-destructive"
      loading={pending}
      onClick={() => {
        if (confirm("Archive this tower and its flats? Booking history is kept.")) run(() => archiveBuilding(id), { onSuccess: () => (window.location.href = "/admin/buildings") });
      }}
    >
      Archive
    </Button>
  );
}

export type FlatRow = { id: string; number: string; floor: string | null; level: number | null; occupied: boolean; residents: number };

function OccupiedSwitch({ row }: { row: FlatRow }) {
  const { pending, run } = useAction();
  return <Switch checked={row.occupied} disabled={pending} onCheckedChange={(c) => run(() => setApartmentOccupied(row.id, c))} aria-label={`Flat ${row.number} occupied`} />;
}

const flatColumns: ColumnDef<FlatRow, unknown>[] = [
  { accessorKey: "number", header: "Flat", cell: ({ row }) => <span className="font-medium">{row.original.number}</span> },
  { accessorKey: "level", header: "Floor", cell: ({ row }) => row.original.floor ?? "—" },
  {
    accessorKey: "residents",
    header: "Residents",
    cell: ({ row }) => (row.original.residents ? <Badge tone="green">{row.original.residents}</Badge> : <span className="text-muted-foreground">—</span>),
  },
  { accessorKey: "occupied", header: "Occupied", enableSorting: false, cell: ({ row }) => <OccupiedSwitch row={row.original} /> },
];

export function FlatsTable({ rows }: { rows: FlatRow[] }) {
  return <DataTable columns={flatColumns} data={rows} searchPlaceholder="Search flats…" empty={<span className="inline-flex items-center gap-2"><Layers className="h-4 w-4" />No flats yet — generate them above.</span>} pageSize={50} />;
}
