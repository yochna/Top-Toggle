"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { useAction } from "@/lib/use-action";
import { replyOnWhatsApp, setWhatsAppHandoff } from "@/lib/actions/whatsapp";

export function WhatsAppReply({ waId, human }: { waId: string; human: boolean }) {
  const [body, setBody] = useState("");
  const { pending, run } = useAction();
  return (
    <div className="space-y-2">
      <Textarea rows={3} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Reply" placeholder="Write a reply. Sending it takes the chat over from the assistant." />
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="outline" loading={pending} onClick={() => run(() => setWhatsAppHandoff(waId, !human))}>{human ? "Hand back to assistant" : "Take over"}</Button>
        <Button loading={pending} disabled={!body.trim()} onClick={() => run(() => replyOnWhatsApp({ waId, body }), { onSuccess: () => setBody("") })}>Send</Button>
      </div>
    </div>
  );
}
