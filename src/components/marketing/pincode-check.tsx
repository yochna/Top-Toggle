"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, MapPin, XCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Result = { valid: boolean; served: boolean; area?: string; city?: string };

/** Asks the database (check_pincode) whether we serve a pincode. No guessing. */
export function PincodeCheck({ tone = "light" }: { tone?: "light" | "dark" }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    if (!/^[1-9][0-9]{5}$/.test(pin)) {
      setError("Enter a 6-digit pincode.");
      return;
    }
    setBusy(true);
    const { data, error: err } = await createClient().rpc("check_pincode", { p_pincode: pin });
    setBusy(false);
    if (err) {
      setError("We couldn't check that right now. Try again in a moment.");
      return;
    }
    setResult(data as Result);
  }

  return (
    <div>
      <form onSubmit={check} className="flex max-w-md gap-2" noValidate>
        <label htmlFor="pincode" className="sr-only">Your pincode</label>
        <div className="relative flex-1">
          <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-muted" aria-hidden />
          <input
            id="pincode"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            value={pin}
            onChange={(e) => {
              setPin(e.target.value.replace(/\D/g, ""));
              setResult(null);
              setError(null);
            }}
            placeholder="Your pincode"
            className={cn(
              "h-12 w-full rounded-xl border bg-white pl-10 pr-3 text-base tabular-nums tracking-wide outline-none transition-shadow",
              "focus-visible:ring-4 focus-visible:ring-brand-green/25 focus-visible:border-brand-green",
            )}
            aria-describedby="pincode-result"
          />
        </div>
        <Button type="submit" size="lg" variant={tone === "dark" ? "secondary" : "outline"} loading={busy} className="h-12 rounded-xl">
          Check area
        </Button>
      </form>
      <div id="pincode-result" aria-live="polite" className="mt-2.5 min-h-6 text-sm">
        {error && <p className="text-destructive">{error}</p>}
        {result?.served && (
          <p className="flex items-center gap-1.5 text-brand-deep">
            <CheckCircle2 className="h-4 w-4" aria-hidden />
            <span>
              We serve {result.area}, {result.city}.{" "}
              <Link href="/app/book" className="font-medium underline underline-offset-4">Tell us what needs repair</Link>
            </span>
          </p>
        )}
        {result && !result.served && result.valid && (
          <p className="flex items-center gap-1.5 text-brand-muted">
            <XCircle className="h-4 w-4" aria-hidden />
            We don&apos;t cover {pin} yet. You can still create an account and save your address for later.
          </p>
        )}
      </div>
    </div>
  );
}
