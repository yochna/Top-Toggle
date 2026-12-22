import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/validation/common";
import { one } from "@/lib/booking-detail";
import { ComplaintForm } from "@/components/complaints/forms";

export const metadata = { title: "Raise a complaint" };

export default async function NewComplaint(props: { searchParams: Promise<{ job?: string }> }) {
  const searchParams = await props.searchParams;
  await requireCustomer();
  let booking: { id: string; label: string } | null = null;
  if (searchParams.job && uuidSchema.safeParse(searchParams.job).success) {
    const { data } = await (await createClient()).from("bookings").select("id, reference, service_categories(name)").eq("id", searchParams.job).maybeSingle();
    if (data) booking = { id: data.id, label: `${data.reference} · ${one(data.service_categories as unknown as { name: string } | null)?.name ?? ""}` };
  }
  return (
    <div className="space-y-4">
      <Link href={booking ? `/app/jobs/${booking.id}` : "/app/complaints"} className="inline-flex items-center gap-1 text-sm text-muted-foreground"><ChevronLeft className="h-4 w-4" />Back</Link>
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Raise a complaint</h1>
      <p className="text-sm text-muted-foreground">Our support team reviews every complaint and replies here. If you ask for it, they can book a free revisit.</p>
      <ComplaintForm booking={booking} />
    </div>
  );
}
