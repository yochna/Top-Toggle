"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { reconcileNow } from "@/lib/actions/payments";

export function ReconcileButton() {
  const { pending, run } = useAction();
  return <Button size="sm" variant="outline" loading={pending} onClick={() => run(() => reconcileNow())}><RefreshCw />Check with Razorpay</Button>;
}
