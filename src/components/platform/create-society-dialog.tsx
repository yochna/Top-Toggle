"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError, FormMessage } from "@/components/ui/misc";
import { createSocietySchema, type CreateSocietyInput } from "@/lib/validation/platform";
import { createSociety } from "@/app/platform/actions";

export function CreateSocietyDialog({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const form = useForm<CreateSocietyInput>({ resolver: zodResolver(createSocietySchema), defaultValues: { plan: "starter" } });
  const e = form.formState.errors;
  useEffect(() => setOpen(defaultOpen), [defaultOpen]);

  const submit = form.handleSubmit((values) =>
    start(async () => {
      setError(null);
      const res = await createSociety(values);
      if (!res.ok) {
        setError(res.error);
        for (const [k, msg] of Object.entries(res.fieldErrors ?? {})) form.setError(k as keyof CreateSocietyInput, { message: msg });
        return;
      }
      toast.success("Society created", { description: res.data?.adminInvite });
      setOpen(false);
      form.reset();
      router.push(`/platform/societies/${res.data!.id}`);
    }),
  );

  const field = (name: keyof CreateSocietyInput, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} aria-invalid={!!e[name]} {...props} {...form.register(name)} />
      <FieldError message={e[name]?.message as string | undefined} />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><Plus />New society</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New society</DialogTitle>
          <DialogDescription>Creates the society with default roles, settings and service catalogue.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5" noValidate>
          <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
            {field("name", "Society name", { placeholder: "Green Valley Residency" })}
            {field("code", "Short code", { placeholder: "GVR", className: "uppercase" })}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {field("city", "City")}
            {field("state", "State")}
            {field("pincode", "PIN code", { inputMode: "numeric" })}
          </div>
          {field("addressLine", "Address")}
          <div className="grid gap-4 sm:grid-cols-3">
            {field("contactEmail", "Office email", { type: "email" })}
            {field("contactPhone", "Office phone", { type: "tel" })}
            <div className="space-y-1.5">
              <Label htmlFor="plan">Plan</Label>
              <NativeSelect id="plan" {...form.register("plan")}>
                <option value="starter">Starter (≤500 flats)</option>
                <option value="growth">Growth (≤2,000 flats)</option>
                <option value="enterprise">Enterprise</option>
              </NativeSelect>
            </div>
          </div>
          <div className="rounded-xl border bg-background p-4">
            <div className="mb-3 text-sm font-medium">First administrator <span className="font-normal text-muted-foreground">(optional)</span></div>
            <div className="grid gap-4 sm:grid-cols-2">
              {field("adminName", "Name")}
              {field("adminEmail", "Email", { type: "email" })}
            </div>
          </div>
          {error && <FormMessage>{error}</FormMessage>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={pending}>Create society</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
