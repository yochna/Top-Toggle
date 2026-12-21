import { Briefcase } from "lucide-react";
import { requirePortal } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/ui/misc";

export const metadata = { title: "Today" };

export default async function TechnicianHome() {
  const { ctx, membership } = await requirePortal("technician");
  const { count } = await createClient()
    .from("booking_assignments")
    .select("id", { count: "exact", head: true })
    .eq("society_id", membership.society_id)
    .in("status", ["pending", "accepted"]);
  const first = (ctx.profile?.full_name ?? "").split(" ")[0];
  return (
    <>
      <h1 className="text-xl font-semibold">Hello{first ? `, ${first}` : ""}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{count ?? 0} open assignment{count === 1 ? "" : "s"}.</p>
      <div className="mt-6">
        <EmptyState icon={<Briefcase />} title="No jobs yet" description="When the society office assigns you a job, it appears here." />
      </div>
    </>
  );
}
