"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { safeNext } from "@/lib/validation/common";
import { AuthShellClient } from "./shell";

function Complete() {
  const router = useRouter();
  const params = useSearchParams();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // React StrictMode runs effects twice in dev
    started.current = true;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    const next = safeNext(params.get("next"));
    // Remove tokens from the address bar and history immediately.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (!access_token || !refresh_token) {
      setFailed(true);
      return;
    }
    const supabase = createClient();
    supabase.auth.setSession({ access_token, refresh_token }).then(async ({ error }) => {
      if (error) return setFailed(true);
      await supabase.rpc("claim_my_memberships");
      router.replace(next);
      router.refresh();
    });
  }, [params, router]);

  return (
    <AuthShellClient failed={failed} />
  );
}

export default function CompletePage() {
  return (
    <Suspense fallback={<div className="flex min-h-dvh items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>}>
      <Complete />
    </Suspense>
  );
}
