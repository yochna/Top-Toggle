import { notFound } from "next/navigation";
import Link from "next/link";
import { format } from "date-fns";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/validation/common";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SocietyStatusBadge } from "@/components/platform/society-status-badge";
import { InviteAdminForm, SocietyStatusControl } from "@/components/platform/society-controls";

export const dynamic = "force-dynamic";

export default async function SocietyDetailPage({ params }: { params: { id: string } }) {
  if (!uuidSchema.safeParse(params.id).success) notFound();
  const supabase = createClient();
  const [{ data: society }, { data: admins }, { data: sub }, { data: audit }] = await Promise.all([
    supabase.from("societies").select("*").eq("id", params.id).maybeSingle(),
    supabase
      .from("user_roles")
      .select("id, roles!inner(key), society_members!inner(id, status, profiles!inner(full_name, email, phone))")
      .eq("society_id", params.id)
      .eq("roles.key", "society_admin"),
    supabase.from("society_subscriptions").select("status, starts_on, ends_on, subscription_plans(name)").eq("society_id", params.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("audit_logs").select("id, action, details, created_at").eq("society_id", params.id).order("created_at", { ascending: false }).limit(10),
  ]);
  if (!society) notFound();

  type AdminRow = { id: string; society_members: { status: string; profiles: { full_name: string | null; email: string | null; phone: string | null } } };
  const adminRows = (admins ?? []) as unknown as AdminRow[];
  const plan = sub as unknown as { status: string; starts_on: string; ends_on: string | null; subscription_plans: { name: string } | null } | null;

  return (
    <>
      <Link href="/platform/societies" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" />Societies
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{society.name}</h1>
        <SocietyStatusBadge status={society.status} />
        <span className="font-mono text-xs text-muted-foreground">{society.code}</span>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle>Administrators</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              {adminRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">No administrator yet. Add one so the society can configure itself.</p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {adminRows.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="font-medium">{a.society_members.profiles.full_name ?? "—"}</span>
                      <span className="truncate text-muted-foreground">{a.society_members.profiles.email ?? a.society_members.profiles.phone}</span>
                    </li>
                  ))}
                </ul>
              )}
              <InviteAdminForm societyId={society.id} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Recent activity</CardTitle></CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {(audit ?? []).map((a) => (
                  <li key={a.id} className="flex justify-between gap-3">
                    <span className="font-mono text-xs">{a.action}</span>
                    <span className="text-muted-foreground">{format(new Date(a.created_at), "d MMM, HH:mm")}</span>
                  </li>
                ))}
                {!audit?.length && <li className="text-muted-foreground">Nothing yet.</li>}
              </ul>
            </CardContent>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Status</CardTitle></CardHeader>
            <CardContent><SocietyStatusControl societyId={society.id} status={society.status} /></CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Details</CardTitle></CardHeader>
            <CardContent>
              <dl className="space-y-2 text-sm">
                {[
                  ["Address", [society.address_line, society.city, society.state, society.pincode].filter(Boolean).join(", ") || "—"],
                  ["Office email", society.contact_email ?? "—"],
                  ["Office phone", society.contact_phone ?? "—"],
                  ["Plan", plan ? `${plan.subscription_plans?.name ?? "—"} · ${plan.status}${plan.ends_on ? ` until ${format(new Date(plan.ends_on), "d MMM yyyy")}` : ""}` : "—"],
                  ["Created", format(new Date(society.created_at), "d MMM yyyy")],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4"><dt className="text-muted-foreground">{k}</dt><dd className="text-right">{v}</dd></div>
                ))}
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
