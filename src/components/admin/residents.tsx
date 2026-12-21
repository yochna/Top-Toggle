"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import type { ColumnDef } from "@tanstack/react-table";
import { MoreHorizontal, Pencil, Plus, Undo2, UserMinus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { DataTable } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAction } from "@/lib/use-action";
import { OCCUPANCY, OCCUPANCY_LABEL, residentSchema, type Occupancy } from "@/lib/validation/residents";
import { createResident, setResidentStatus, updateResident } from "@/app/admin/residents/actions";

export type FlatOption = { id: string; label: string };
export type ResidentRow = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  occupancy: Occupancy;
  isPrimary: boolean;
  status: "active" | "former";
  linked: boolean;
  movedInOn: string | null;
  movedOutOn: string | null;
  apartmentId: string;
  flat: string;
  tower: string;
};

type FormValues = z.input<typeof residentSchema>;

export function ResidentDialog({ flats, resident, trigger, open: controlledOpen, onOpenChange }: {
  flats: FlatOption[];
  resident?: ResidentRow;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (o: boolean) => void;
}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen ?? innerOpen;
  const setOpen = onOpenChange ?? setInnerOpen;
  const { pending, run } = useAction();
  const form = useForm<FormValues>({
    resolver: zodResolver(residentSchema),
    defaultValues: {
      apartmentId: resident?.apartmentId ?? "",
      fullName: resident?.fullName ?? "",
      email: resident?.email ?? "",
      phone: resident?.phone ?? "",
      occupancy: resident?.occupancy ?? "owner",
      isPrimary: resident?.isPrimary ?? false,
      movedInOn: resident?.movedInOn ?? "",
    },
  });
  const e = form.formState.errors;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {controlledOpen === undefined && <DialogTrigger asChild>{trigger ?? <Button><Plus />Add resident</Button>}</DialogTrigger>}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{resident ? "Edit resident" : "Add resident"}</DialogTitle>
          <DialogDescription>They sign in with this email or mobile. Changing either re-checks who can access the flat.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={form.handleSubmit((v) =>
            run(() => (resident ? updateResident(resident.id, v) : createResident(v)), {
              form,
              onSuccess: () => {
                setOpen(false);
                if (!resident) form.reset();
              },
            }),
          )}
        >
          <div className="space-y-1.5">
            <Label htmlFor="r-flat">Flat</Label>
            <NativeSelect id="r-flat" aria-invalid={!!e.apartmentId} {...form.register("apartmentId")}>
              <option value="">Choose a flat…</option>
              {flats.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </NativeSelect>
            <FieldError message={e.apartmentId?.message} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="r-name">Full name</Label>
            <Input id="r-name" autoComplete="off" aria-invalid={!!e.fullName} {...form.register("fullName")} />
            <FieldError message={e.fullName?.message} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="r-email">Email</Label>
              <Input id="r-email" type="email" autoComplete="off" aria-invalid={!!e.email} {...form.register("email")} />
              <FieldError message={e.email?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-phone">Mobile</Label>
              <Input id="r-phone" type="tel" inputMode="tel" placeholder="98765 43210" aria-invalid={!!e.phone} {...form.register("phone")} />
              <FieldError message={e.phone?.message} />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="r-occ">Lives here as</Label>
              <NativeSelect id="r-occ" {...form.register("occupancy")}>
                {OCCUPANCY.map((o) => <option key={o} value={o}>{OCCUPANCY_LABEL[o]}</option>)}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-in">Moved in</Label>
              <Input id="r-in" type="date" {...form.register("movedInOn")} />
              <FieldError message={e.movedInOn?.message} />
            </div>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm">
            <span>Primary contact for this flat</span>
            <Switch checked={!!form.watch("isPrimary")} onCheckedChange={(c) => form.setValue("isPrimary", c)} />
          </label>
          <DialogFooter>
            <Button type="submit" loading={pending}>{resident ? "Save" : "Add resident"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RowActions({ row, flats }: { row: ResidentRow; flats: FlatOption[] }) {
  const [editing, setEditing] = useState(false);
  const { pending, run } = useAction();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for ${row.fullName}`} disabled={pending}><MoreHorizontal /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {row.status === "active" ? (
            <>
              <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil />Edit</DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive"
                onSelect={() => {
                  if (confirm(`Mark ${row.fullName} as moved out? They will lose access to this society. Their past bookings are kept.`)) run(() => setResidentStatus(row.id, false));
                }}
              >
                <UserMinus />Mark moved out
              </DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem onSelect={() => run(() => setResidentStatus(row.id, true))}><Undo2 />Reactivate</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {editing && <ResidentDialog flats={flats} resident={row} open={editing} onOpenChange={setEditing} />}
    </>
  );
}

export function ResidentsTable({ rows, flats, canManage, view }: { rows: ResidentRow[]; flats: FlatOption[]; canManage: boolean; view: "active" | "former" }) {
  const columns: ColumnDef<ResidentRow, unknown>[] = [
    {
      accessorKey: "fullName",
      header: "Name",
      cell: ({ row: { original: r } }) => (
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-medium">
            {r.fullName}
            {r.isPrimary && <Badge tone="outline">Primary</Badge>}
          </div>
          <div className="truncate text-xs text-muted-foreground">{[r.email, r.phone].filter(Boolean).join(" · ")}</div>
        </div>
      ),
    },
    { id: "flat", accessorFn: (r) => `${r.tower} ${r.flat}`, header: "Flat", cell: ({ row: { original: r } }) => <span className="whitespace-nowrap">{r.tower ? `${r.tower} · ` : ""}{r.flat}</span> },
    { accessorKey: "occupancy", header: "Type", cell: ({ row }) => OCCUPANCY_LABEL[row.original.occupancy] },
    view === "active"
      ? {
          accessorKey: "linked",
          header: "Account",
          cell: ({ row }) => (row.original.linked ? <Badge tone="green">Signed up</Badge> : <Badge tone="amber">Not yet</Badge>),
        }
      : { accessorKey: "movedOutOn", header: "Moved out", cell: ({ row }) => row.original.movedOutOn ?? "—" },
    { id: "contact", accessorFn: (r) => `${r.email ?? ""} ${r.phone ?? ""}` },
  ];
  if (canManage) columns.push({ id: "actions", header: () => <span className="sr-only">Actions</span>, enableSorting: false, cell: ({ row }) => <div className="text-right"><RowActions row={row.original} flats={flats} /></div> });
  return (
    <DataTable
      columns={columns}
      data={rows}
      searchPlaceholder="Search name, flat, email, mobile…"
      empty={<span className="inline-flex items-center gap-2"><Users className="h-4 w-4" />{view === "active" ? "No residents yet." : "Nobody has moved out."}</span>}
      pageSize={50}
      hiddenColumns={["contact"]}
    />
  );
}
