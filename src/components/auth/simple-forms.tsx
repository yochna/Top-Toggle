"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError, FormMessage } from "@/components/ui/misc";
import { forgotSchema, resetSchema, signUpSchema } from "@/lib/validation/auth";
import { requestPasswordReset, signUp, updatePassword } from "@/app/(auth)/actions";
import { reach } from "@/lib/reach";

type Res = { ok: boolean; error?: string; message?: string; fieldErrors?: Record<string, string> } | void;

function useSubmit() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [done, setDone] = useState(false);
  const run = (fn: () => Promise<Res>) =>
    start(async () => {
      setMsg(null);
      const r = await reach(fn);
      if (!r) return;
      if (!r.ok) setMsg({ tone: "error", text: r.error ?? "Something went wrong." });
      else {
        setDone(true);
        if (r.message) setMsg({ tone: "success", text: r.message });
      }
    });
  return { pending, msg, run, done };
}

export function SignUpForm({ next }: { next?: string }) {
  const s = useSubmit();
  const f = useForm<z.infer<typeof signUpSchema>>({ resolver: zodResolver(signUpSchema) });
  const e = f.formState.errors;
  if (s.done && s.msg) return <FormMessage tone="success">{s.msg.text}</FormMessage>;
  return (
    <form onSubmit={f.handleSubmit((v) => s.run(() => signUp(v, next)))} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="fullName">Full name</Label>
        <Input id="fullName" autoComplete="name" aria-invalid={!!e.fullName} {...f.register("fullName")} />
        <FieldError message={e.fullName?.message} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" type="email" autoComplete="email" inputMode="email" aria-invalid={!!e.email} {...f.register("email")} />
        <FieldError message={e.email?.message} />
        <p className="text-xs text-muted-foreground">Use an email you can open: password resets are sent here.</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!e.password} {...f.register("password")} />
        <FieldError message={e.password?.message} />
      </div>
      {s.msg && <FormMessage tone={s.msg.tone}>{s.msg.text}</FormMessage>}
      <Button type="submit" className="w-full" size="lg" loading={s.pending}>Create account</Button>
      <p className="text-xs text-muted-foreground">
        By continuing you agree to our <a href="/terms" className="underline">Terms</a> and <a href="/privacy" className="underline">Privacy Notice</a>.
      </p>
    </form>
  );
}

export function ForgotForm({ next }: { next?: string }) {
  const s = useSubmit();
  const f = useForm<z.infer<typeof forgotSchema>>({ resolver: zodResolver(forgotSchema) });
  if (s.done && s.msg) return <FormMessage tone="success">{s.msg.text}</FormMessage>;
  return (
    <form onSubmit={f.handleSubmit((v) => s.run(() => requestPasswordReset(v, next)))} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" type="email" autoComplete="email" aria-invalid={!!f.formState.errors.email} {...f.register("email")} />
        <FieldError message={f.formState.errors.email?.message} />
      </div>
      {s.msg && <FormMessage tone={s.msg.tone}>{s.msg.text}</FormMessage>}
      <Button type="submit" className="w-full" size="lg" loading={s.pending}>Send reset link</Button>
    </form>
  );
}

export function ResetForm({ next }: { next?: string }) {
  const s = useSubmit();
  const f = useForm<z.infer<typeof resetSchema>>({ resolver: zodResolver(resetSchema) });
  const e = f.formState.errors;
  return (
    <form onSubmit={f.handleSubmit((v) => s.run(() => updatePassword(v, next)))} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="password">New password</Label>
        <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!e.password} {...f.register("password")} />
        <FieldError message={e.password?.message} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="confirm">Confirm password</Label>
        <Input id="confirm" type="password" autoComplete="new-password" aria-invalid={!!e.confirm} {...f.register("confirm")} />
        <FieldError message={e.confirm?.message} />
      </div>
      {s.msg && <FormMessage tone={s.msg.tone}>{s.msg.text}</FormMessage>}
      <Button type="submit" className="w-full" size="lg" loading={s.pending}>Update password</Button>
    </form>
  );
}
