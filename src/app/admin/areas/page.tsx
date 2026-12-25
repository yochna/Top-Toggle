import { requireStaff } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { AreaForm } from "@/components/admin/catalogue";

export const metadata = { title: "Service areas" };

export default async function AdminAreas() {
  await requireStaff("areas.manage");
  const { data, error } = await (await createClient()).from("service_areas").select("*").order("city").order("pincode");
  if (error) throw new Error(error.message);
  return (
    <div className="space-y-5">
      <PageHeader title="Service areas" description="Pincodes where customers can request repairs. Pros choose their own travel area; a job only reaches Pros whose area covers it." actions={<AreaForm />} />
      <div tabIndex={0} role="region" aria-label="Service areas" className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr><th className="px-4 py-2.5 font-medium">Pincode</th><th className="px-4 py-2.5 font-medium">Area</th><th className="px-4 py-2.5 font-medium">City</th><th className="px-4 py-2.5 font-medium">Status</th><th /></tr>
          </thead>
          <tbody className="divide-y">
            {(data ?? []).map((a) => (
              <tr key={a.pincode}>
                <td className="px-4 py-2 font-medium tabular-nums">{a.pincode}</td>
                <td className="px-4 py-2">{a.area_name}</td>
                <td className="px-4 py-2">{a.city}{a.state ? `, ${a.state}` : ""}</td>
                <td className="px-4 py-2">{a.is_active ? <Badge tone="green">Taking jobs</Badge> : <Badge tone="neutral">Paused</Badge>}</td>
                <td className="px-4 py-2 text-right"><AreaForm initial={{ pincode: a.pincode, areaName: a.area_name, city: a.city, state: a.state ?? "", isActive: a.is_active }} /></td>
              </tr>
            ))}
            {!data?.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">No pincodes yet. Add the first one to start taking jobs.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
