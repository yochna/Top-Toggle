"use client";

import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { waMeLink } from "@/lib/waLinks";
import { createWhatsAppCode, disconnectWhatsApp } from "@/lib/actions/whatsapp";

export function WhatsAppLink({ linkedTo, number }: { linkedTo: string | null; number: string }) {
  const [code, setCode] = useState<string | null>(null);
  const { pending, run } = useAction();
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4">
      <div>
        <h2 className="flex items-center gap-2 font-medium"><MessageCircle className="h-4 w-4 text-primary" aria-hidden />WhatsApp assistant</h2>
        <p className="mt-1 text-sm text-muted-foreground">{linkedTo ? `Connected to ${linkedTo}. You can ask about your bookings there.` : "Connect your WhatsApp to ask about your bookings in chat. Replies are automated; you can ask for a person any time."}</p>
      </div>
      {linkedTo ? (
        <Button size="sm" variant="outline" loading={pending} onClick={() => run(() => disconnectWhatsApp())}>Disconnect</Button>
      ) : code ? (
        <div className="space-y-2 text-sm">
          <p>Send this message within 10 minutes: <strong className="font-mono">LINK {code}</strong></p>
          <Button asChild size="sm"><a href={waMeLink(number, `LINK ${code}`)} target="_blank" rel="noreferrer">Open WhatsApp to send it</a></Button>
          <p className="text-xs text-muted-foreground">Don&apos;t share the code. Whoever sends it can see your bookings.</p>
        </div>
      ) : (
        <Button size="sm" variant="outline" loading={pending} onClick={() => run(() => createWhatsAppCode(), { refresh: false, onSuccess: (r) => setCode(r.ok ? r.data?.code ?? null : null) })}>Connect WhatsApp</Button>
      )}
    </section>
  );
}
