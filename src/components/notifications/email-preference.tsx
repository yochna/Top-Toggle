"use client";

import { Switch } from "@/components/ui/switch";
import { useAction } from "@/lib/use-action";
import { setEmailPreference } from "@/lib/actions/notifications";

export function EmailPreference({ enabled, hasEmail }: { enabled: boolean; hasEmail: boolean }) {
  const { pending, run } = useAction();
  return (
    <label className="flex items-center justify-between gap-4 rounded-2xl border bg-card px-4 py-3 text-sm">
      <span>
        <span className="block font-medium">Email updates</span>
        <span className="block text-muted-foreground">{hasEmail ? "Get request and job updates by email as well as in the app." : "Add an email address to your account to get email updates."}</span>
      </span>
      <Switch aria-label="Email updates" checked={enabled && hasEmail} disabled={pending || !hasEmail} onCheckedChange={(v) => run(() => setEmailPreference(v))} />
    </label>
  );
}
