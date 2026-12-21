import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requirePortal } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/validation/common";
import { ComplaintForm } from "@/components/complaints/forms";

export const metadata = { title: "New complaint" };

export default async function NewComplaint({ searchParams }: { searchParams: { booking?: string } }) {
  await requirePortal("resident");
  let booking: { id: string; label: string } | null = null;
  if (searchParams.booking && uuidSchema.safeParse(searchParams.booking).success) {
    const { data } = await createClient().from("bookings").select("id, reference, service_categories(name)").eq("id", searchParams.booking).maybeSingle();
    if (data) {
      const c = data.service_categories as unknown as { name: string } | { name: string }[] | null;
      booking = { id: data.id, label: `${data.reference} · ${(Array.isArray(c) ? c[0] : c)?.name ?? ""}` };
    }
  }
  return (
    <div className="space-y-4">
      <Link href={booking ? `/app/requests/${booking.id}` : "/app/complaints"} className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />Back</Link>
      <h1 className="text-xl font-semibold">Raise a complaint</h1>
      <p className="text-sm text-muted-foreground">The society office will review it and keep you updated here.</p>
      <ComplaintForm booking={booking} />
    </div>
  );
}
