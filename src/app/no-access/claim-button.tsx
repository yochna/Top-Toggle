"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { claimMemberships } from "@/app/(auth)/actions";

export function ClaimButton() {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      className="w-full"
      size="lg"
      loading={pending}
      onClick={() =>
        start(async () => {
          const res = await claimMemberships();
          if (!res.ok) toast.error(res.error);
          else if (res.data) router.push("/go");
          else toast.info(res.message ?? "Not listed yet.");
        })
      }
    >
      I've been added — check again
    </Button>
  );
}
