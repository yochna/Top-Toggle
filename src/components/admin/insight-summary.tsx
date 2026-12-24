"use client";

import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { explainInsights } from "@/lib/actions/insights";

/** Asks the AI to put the findings into a few sentences. Runs only when somebody taps it. */
export function InsightSummary({ from, to }: { from: string; to: string }) {
  const [pending, start] = useTransition();
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null);
  if (answer?.ok) return <div className="rounded-2xl bg-secondary p-5" role="status"><p className="flex items-center gap-2 text-sm font-medium text-brand-deep"><Sparkles className="h-4 w-4" aria-hidden />Written by AI from the findings above. Check it before you act.</p><p className="mt-2 max-w-[75ch]">{answer.text}</p></div>;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" loading={pending} onClick={() => start(async () => { try { setAnswer(await explainInsights(from, to)); } catch { setAnswer({ ok: false, text: "No connection. Try again." }); } })}><Sparkles />Summarise with AI</Button>
      {answer && <p role="alert" className="text-sm text-muted-foreground">{answer.text}</p>}
    </div>
  );
}
