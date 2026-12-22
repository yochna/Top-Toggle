"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/** Shown when a page fails. The details stay in the server log; the digest links the two. */
export function PageError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-16 text-center">
      <h1 className="font-display text-2xl font-bold">This page didn&apos;t load</h1>
      <p className="text-sm text-muted-foreground">Nothing you did is lost. Check your internet and try again.</p>
      <Button size="lg" onClick={() => retry()}>Try again</Button>
      {error.digest && <p className="text-xs text-muted-foreground">If it keeps happening, tell support this code: {error.digest}</p>}
    </div>
  );
}
