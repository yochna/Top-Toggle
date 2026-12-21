"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { FieldError } from "@/components/ui/misc";
import { inviteAdminSchema } from "@/lib/validation/platform";
import { inviteSocietyAdmin, setSocietyStatus } from "@/app/platform/actions";

export function InviteAdminForm({ societyId }: { societyId: string }) {
  const [pending, start] = useTransition();
  const form = useForm<z.input<typeof inviteAdminSchema>>({ resolver: zodResolver(inviteAdminSchema) });
  return (
    <form
      noValidate
      className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={form.handleSubmit((v) =>
        start(async () => {
          const res = await inviteSocietyAdmin(societyId, v);
          if (res.ok) {
            toast.success(res.message);
            form.reset();
          } else toast.error(res.error);
        }),
      )}
    >
      <Input placeholder="Name (optional)" {...form.register("fullName")} />
      <div>
        <Input type="email" placeholder="admin@society.in" aria-invalid={!!form.formState.errors.email} {...form.register("email")} />
        <FieldError message={form.formState.errors.email?.message} />
      </div>
      <Button type="submit" variant="secondary" loading={pending}>Add admin</Button>
    </form>
  );
}

const STATUSES = ["onboarding", "active", "suspended", "deactivated"] as const;

export function SocietyStatusControl({ societyId, status }: { societyId: string; status: (typeof STATUSES)[number] }) {
  const [value, setValue] = useState(status);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <NativeSelect value={value} onChange={(e) => setValue(e.target.value as typeof value)} aria-label="Society status">
        {STATUSES.map((s) => <option key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)}</option>)}
      </NativeSelect>
      {value !== status && (
        <>
          <Input placeholder="Reason (recorded in audit log)" value={reason} onChange={(e) => setReason(e.target.value)} />
          {(value === "suspended" || value === "deactivated") && (
            <p className="text-xs text-muted-foreground">Members of this society will lose access immediately. Data is retained.</p>
          )}
          <Button
            className="w-full"
            variant={value === "suspended" || value === "deactivated" ? "destructive" : "default"}
            loading={pending}
            onClick={() =>
              start(async () => {
                const res = await setSocietyStatus(societyId, { status: value, reason });
                if (res.ok) toast.success(res.message);
                else toast.error(res.error);
              })
            }
          >
            Change status
          </Button>
        </>
      )}
    </div>
  );
}
