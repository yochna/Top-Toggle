"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/lib/use-action";
import { updateMyName } from "@/lib/actions/account";

export function NameForm({ initial }: { initial: string }) {
  const [name, setName] = useState(initial);
  const { pending, run } = useAction();
  return (
    <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => updateMyName(name)); }}>
      <div className="flex-1 space-y-1.5">
        <Label htmlFor="acct-name">Your name</Label>
        <Input id="acct-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" />
      </div>
      <Button type="submit" variant="outline" loading={pending} disabled={name.trim().length < 2 || name.trim() === initial}>Save</Button>
    </form>
  );
}
