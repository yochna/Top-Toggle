"use client";

import { Button } from "@/components/ui/button";
import { testIntegration } from "@/lib/actions/integrations";
import { useAction } from "@/lib/use-action";

export function TestIntegration({ id, name }: { id: "razorpay" | "whatsapp" | "ai" | "gemini"; name: string }) {
  const { pending, run } = useAction();
  return <Button size="sm" variant="outline" loading={pending} aria-label={`Test ${name}`} onClick={() => run(() => testIntegration(id), { refresh: false })}>Test</Button>;
}
