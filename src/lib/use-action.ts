"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { reach } from "@/lib/reach";
import type { FieldValues, Path, UseFormReturn } from "react-hook-form";

type Result = { ok: boolean; error?: string; message?: string; fieldErrors?: Record<string, string>; data?: unknown };

/**
 * Runs a server action with consistent feedback: toast on success/failure,
 * server field errors mapped onto the form, and a router refresh.
 */
export function useAction() {
  const [pending, start] = useTransition();
  const router = useRouter();
  function run<R extends Result, F extends FieldValues = FieldValues>(
    fn: () => Promise<R>,
    opts: { form?: UseFormReturn<F>; onSuccess?: (r: R) => void; success?: string; refresh?: boolean } = {},
  ) {
    start(async () => {
      const r = await reach<Result>(fn) as R;
      if (!r.ok) {
        if (opts.form && r.fieldErrors) {
          for (const [k, m] of Object.entries(r.fieldErrors)) opts.form.setError(k as Path<F>, { message: m });
        }
        toast.error(r.error ?? "Something went wrong.");
        // Refused by the server and not over something typed: this page is probably out of date.
        if (!r.fieldErrors && !("offline" in r) && opts.refresh !== false) router.refresh();
        return;
      }
      const msg = opts.success ?? r.message;
      if (msg) toast.success(msg);
      if (opts.refresh !== false) router.refresh();
      opts.onSuccess?.(r);
    });
  }
  return { pending, run };
}
