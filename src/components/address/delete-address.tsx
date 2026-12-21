"use client";

import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { deleteAddress } from "@/lib/actions/bookings";

export function DeleteAddressButton({ id }: { id: string }) {
  const { pending, run } = useAction();
  return (
    <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" loading={pending}
      onClick={() => { if (confirm("Remove this address? Past jobs keep their copy of it.")) run(() => deleteAddress(id)); }}>
      Remove
    </Button>
  );
}
