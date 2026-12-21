"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/ui/misc";
import { DataTable } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { useAction } from "@/lib/use-action";
import { vendorSchema } from "@/lib/validation/technicians";
import { createVendor, setVendorActive, updateVendor } from "@/app/admin/vendors/actions";

export type VendorRow = { id: string; name: string; contactPerson: string | null; phone: string | null; email: string | null; gstin: string | null; notes: string | null; isActive: boolean; technicians: number };

export function VendorDialog({ vendor, trigger }: { vendor?: VendorRow; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { pending, run } = useAction();
  const form = useForm<z.input<typeof vendorSchema>>({
    resolver: zodResolver(vendorSchema),
    defaultValues: { name: vendor?.name ?? "", contactPerson: vendor?.contactPerson ?? "", phone: vendor?.phone ?? "", email: vendor?.email ?? "", gstin: vendor?.gstin ?? "", notes: vendor?.notes ?? "" },
  });
  const e = form.formState.errors;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button><Plus />Add vendor</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{vendor ? "Edit vendor" : "Add vendor"}</DialogTitle></DialogHeader>
        <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => run(() => (vendor ? updateVendor(vendor.id, v) : createVendor(v)), { form, onSuccess: () => { setOpen(false); if (!vendor) form.reset(); } }))}>
          <div className="space-y-1.5"><Label htmlFor="v-name">Business name</Label><Input id="v-name" {...form.register("name")} /><FieldError message={e.name?.message} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="v-cp">Contact person</Label><Input id="v-cp" {...form.register("contactPerson")} /></div>
            <div className="space-y-1.5"><Label htmlFor="v-phone">Mobile</Label><Input id="v-phone" type="tel" {...form.register("phone")} /><FieldError message={e.phone?.message} /></div>
            <div className="space-y-1.5"><Label htmlFor="v-email">Email</Label><Input id="v-email" type="email" {...form.register("email")} /><FieldError message={e.email?.message} /></div>
            <div className="space-y-1.5"><Label htmlFor="v-gst">GSTIN</Label><Input id="v-gst" className="uppercase" {...form.register("gstin")} /><FieldError message={e.gstin?.message} /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="v-notes">Notes</Label><Textarea id="v-notes" rows={2} {...form.register("notes")} /></div>
          <DialogFooter><Button type="submit" loading={pending}>{vendor ? "Save" : "Add vendor"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function VendorActions({ v }: { v: VendorRow }) {
  const { pending, run } = useAction();
  return (
    <div className="flex justify-end gap-1">
      <VendorDialog vendor={v} trigger={<Button variant="ghost" size="sm">Edit</Button>} />
      <Button variant="ghost" size="sm" loading={pending} onClick={() => run(() => setVendorActive(v.id, !v.isActive))}>{v.isActive ? "Deactivate" : "Reactivate"}</Button>
    </div>
  );
}

export function VendorsTable({ rows }: { rows: VendorRow[] }) {
  const columns: ColumnDef<VendorRow, unknown>[] = [
    {
      accessorKey: "name",
      header: "Vendor",
      cell: ({ row: { original: v } }) => (
        <div>
          <div className="flex items-center gap-2 font-medium">{v.name}{!v.isActive && <Badge>Inactive</Badge>}</div>
          <div className="text-xs text-muted-foreground">{[v.contactPerson, v.phone, v.email].filter(Boolean).join(" · ")}</div>
        </div>
      ),
    },
    { accessorKey: "gstin", header: "GSTIN", cell: ({ row }) => <span className="font-mono text-xs">{row.original.gstin ?? "—"}</span> },
    { accessorKey: "technicians", header: "Technicians", cell: ({ row }) => <span className="tabular">{row.original.technicians}</span> },
    { id: "actions", header: () => <span className="sr-only">Actions</span>, enableSorting: false, cell: ({ row }) => <VendorActions v={row.original} /> },
  ];
  return <DataTable columns={columns} data={rows} searchPlaceholder="Search vendors…" empty={<span className="inline-flex items-center gap-2"><Store className="h-4 w-4" />No vendors yet.</span>} />;
}
