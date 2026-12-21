import Link from "next/link";
import type { Metadata } from "next";
import { format } from "date-fns";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { SocietyStatusBadge } from "@/components/platform/society-status-badge";
import { CreateSocietyDialog } from "@/components/platform/create-society-dialog";
import { Building2 } from "lucide-react";

export const metadata: Metadata = { title: "Societies" };

export default async function SocietiesPage({ searchParams }: { searchParams: { new?: string } }) {
  const { data, error } = await createClient()
    .from("societies")
    .select("id, name, code, city, status, created_at")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (
    <>
      <PageHeader title="Societies" description="Create, activate and suspend societies." actions={<CreateSocietyDialog defaultOpen={searchParams.new === "1"} />} />
      {data.length === 0 ? (
        <EmptyState icon={<Building2 />} title="No societies yet" description="Create the first society to start onboarding." />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="border-b bg-background text-left text-xs text-muted-foreground">
              <tr><th className="px-5 py-2.5 font-medium">Society</th><th className="font-medium">Code</th><th className="font-medium">City</th><th className="font-medium">Status</th><th className="px-5 text-right font-medium">Created</th></tr>
            </thead>
            <tbody className="divide-y">
              {data.map((s) => (
                <tr key={s.id} className="hover:bg-background">
                  <td className="px-5 py-3"><Link href={`/platform/societies/${s.id}`} className="font-medium hover:underline">{s.name}</Link></td>
                  <td className="font-mono text-xs">{s.code}</td>
                  <td>{s.city ?? "—"}</td>
                  <td><SocietyStatusBadge status={s.status} /></td>
                  <td className="px-5 text-right text-muted-foreground">{format(new Date(s.created_at), "d MMM yyyy")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
