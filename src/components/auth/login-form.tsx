"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, Mail, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FieldError, FormMessage } from "@/components/ui/misc";
import { magicLinkSchema, phoneOtpSchema, signInSchema } from "@/lib/validation/auth";
import { sendMagicLink, sendPhoneOtp, signInWithPassword, verifyPhoneOtp } from "@/app/(auth)/actions";
import { authHref } from "@/lib/auth/society-entry";
import type { z } from "zod";
import { reach } from "@/lib/reach";

type Msg = { tone: "error" | "success"; text: string } | null;

function useServerAction() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string } | undefined | void>) =>
    start(async () => {
      setMsg(null);
      const res = await reach(fn);
      if (!res) return; // redirected
      if (!res.ok) setMsg({ tone: "error", text: res.error ?? "Something went wrong." });
      else if (res.message) setMsg({ tone: "success", text: res.message });
    });
  return { pending, msg, run };
}

function PasswordTab({ next }: { next?: string }) {
  const { pending, msg, run } = useServerAction();
  const form = useForm<z.infer<typeof signInSchema>>({ resolver: zodResolver(signInSchema) });
  return (
    <form onSubmit={form.handleSubmit((v) => run(() => signInWithPassword(v, next)))} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" type="email" autoComplete="email" inputMode="email" aria-invalid={!!form.formState.errors.email} {...form.register("email")} />
        <FieldError message={form.formState.errors.email?.message} />
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Password</Label>
          <Link href={authHref("/forgot-password", next)} className="text-xs font-medium text-secondary-foreground hover:underline">Forgot password?</Link>
        </div>
        <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!form.formState.errors.password} {...form.register("password")} />
        <FieldError message={form.formState.errors.password?.message} />
      </div>
      {msg && <FormMessage tone={msg.tone}>{msg.text}</FormMessage>}
      <Button type="submit" className="w-full" size="lg" loading={pending}>Sign in</Button>
    </form>
  );
}

function MagicLinkTab({ next }: { next?: string }) {
  const { pending, msg, run } = useServerAction();
  const form = useForm<z.infer<typeof magicLinkSchema>>({ resolver: zodResolver(magicLinkSchema) });
  return (
    <form onSubmit={form.handleSubmit((v) => run(() => sendMagicLink(v, next)))} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="ml-email">Email</Label>
        <Input id="ml-email" type="email" autoComplete="email" inputMode="email" aria-invalid={!!form.formState.errors.email} {...form.register("email")} />
        <FieldError message={form.formState.errors.email?.message} />
      </div>
      {msg && <FormMessage tone={msg.tone}>{msg.text}</FormMessage>}
      <Button type="submit" className="w-full" size="lg" loading={pending}>Email me a sign-in link</Button>
    </form>
  );
}

function PhoneTab({ next }: { next?: string }) {
  const { pending, msg, run } = useServerAction();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const form = useForm<{ phone: string }>({ resolver: zodResolver(phoneOtpSchema) });

  if (sentTo) {
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => verifyPhoneOtp({ phone: sentTo, token }, next));
        }}
      >
        <p className="text-sm text-muted-foreground">Enter the 6-digit code sent to <span className="font-medium text-foreground">{sentTo}</span>.</p>
        <Input
          aria-label="6-digit code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          className="text-center text-lg tracking-[0.4em]"
          value={token}
          onChange={(e) => setToken(e.target.value.replace(/\D/g, ""))}
        />
        {msg && <FormMessage tone={msg.tone}>{msg.text}</FormMessage>}
        <Button type="submit" className="w-full" size="lg" loading={pending} disabled={token.length !== 6}>Verify and sign in</Button>
        <button type="button" className="w-full text-sm text-muted-foreground hover:text-foreground" onClick={() => setSentTo(null)}>
          Use a different number
        </button>
      </form>
    );
  }

  return (
    <form
      onSubmit={form.handleSubmit((v) =>
        run(async () => {
          const res = await sendPhoneOtp(v);
          if (res.ok) setSentTo(phoneOtpSchema.parse(v).phone);
          return res;
        }),
      )}
      className="space-y-4"
      noValidate
    >
      <div className="space-y-1.5">
        <Label htmlFor="phone">Mobile number</Label>
        <div className="flex">
          <span className="inline-flex items-center rounded-l-lg border border-r-0 border-input bg-muted px-3 text-sm text-muted-foreground">+91</span>
          <Input id="phone" type="tel" inputMode="tel" autoComplete="tel-national" className="rounded-l-none" placeholder="98765 43210" aria-invalid={!!form.formState.errors.phone} {...form.register("phone")} />
        </div>
        <FieldError message={form.formState.errors.phone?.message} />
      </div>
      {msg && <FormMessage tone={msg.tone}>{msg.text}</FormMessage>}
      <Button type="submit" className="w-full" size="lg" loading={pending}>Send code</Button>
    </form>
  );
}

export function LoginForm({ next, error }: { next?: string; error?: string }) {
  return (
    <>
      {error === "link" && (
        <div className="mb-4">
          <FormMessage>That sign-in link is invalid or has expired. Request a new one below.</FormMessage>
        </div>
      )}
      <Tabs defaultValue="password">
        <TabsList className="w-full">
          <TabsTrigger value="password" className="min-w-0 px-1.5 max-sm:[&_svg]:hidden sm:px-3"><KeyRound />Password</TabsTrigger>
          <TabsTrigger value="link" className="min-w-0 px-1.5 max-sm:[&_svg]:hidden sm:px-3"><Mail />Email link</TabsTrigger>
          <TabsTrigger value="phone" className="min-w-0 px-1.5 max-sm:[&_svg]:hidden sm:px-3"><Smartphone />Phone</TabsTrigger>
        </TabsList>
        <TabsContent value="password"><PasswordTab next={next} /></TabsContent>
        <TabsContent value="link"><MagicLinkTab next={next} /></TabsContent>
        <TabsContent value="phone"><PhoneTab next={next} /></TabsContent>
      </Tabs>
    </>
  );
}
