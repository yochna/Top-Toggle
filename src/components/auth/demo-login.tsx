"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/misc";
import { demoSignIn } from "@/app/(auth)/demo-actions";
import { reach } from "@/lib/reach";

/** For testing: open the app as a made-up person, without a password. */
export function DemoLogin({ roles }: { roles: { key: string; label: string; hint: string }[] }) {
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <div className="grid gap-3">
        {roles.map((r) => (
          <Button key={r.key} variant="outline" className="h-auto min-h-16 flex-col items-start gap-0 whitespace-normal rounded-xl bg-card px-4 py-2 text-left" loading={pending && picked === r.key} disabled={pending}
            onClick={() => { setPicked(r.key); setError(null); start(async () => { const res = await reach(() => demoSignIn(r.key)); if (res && !res.ok) setError(res.error); }); }}>
            <span className="font-semibold">{r.label}</span><span className="text-xs font-normal text-muted-foreground">{r.hint}</span>
          </Button>
        ))}
      </div>
      {pending && <p role="status" className="text-sm text-muted-foreground">Opening. The first time takes up to a minute.</p>}
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  );
}
