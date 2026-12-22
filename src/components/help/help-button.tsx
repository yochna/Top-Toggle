"use client";

import { MessageCircle } from "lucide-react";
import { openHelp } from "./help-chat";

/** Help from inside a page, where a floating button would cover something. */
export function HelpButton({ whatsapp }: { whatsapp?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      <button type="button" onClick={openHelp} className="inline-flex min-h-10 items-center gap-2 font-semibold text-brand-deep underline-offset-4 hover:underline"><MessageCircle className="h-4 w-4" aria-hidden />Need help?</button>
      {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="text-muted-foreground underline underline-offset-4">Chat on WhatsApp</a>}
    </div>
  );
}
