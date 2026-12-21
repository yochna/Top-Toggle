import { requirePortal } from "@/lib/auth/context";
import { emailEnabled } from "@/lib/notifications";
import { EmailPreference } from "@/components/notifications/email-preference";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Profile" };

type Named = { name: string };
const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? x[0] ?? null : x);

export default async function ResidentProfile() {
  const { ctx, membership } = await requirePortal("resident");
  const emailOn = await emailEnabled(ctx.userId);
  const { data: flats } = await createClient()
    .from("apartment_residents")
    .select("id, occupancy, apartments(number, buildings(name))")
    .eq("society_id", membership.society_id)
    .eq("member_id", membership.member_id)
    .eq("status", "active");
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Profile</h1>
      <dl className="divide-y rounded-2xl border bg-card text-sm">
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 text-muted-foreground">Name</dt><dd>{ctx.profile?.full_name ?? "—"}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 text-muted-foreground">Email</dt><dd className="break-all">{ctx.email ?? "—"}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 text-muted-foreground">Phone</dt><dd>{ctx.phone ?? "—"}</dd></div>
        <div className="flex gap-4 px-4 py-3"><dt className="w-24 text-muted-foreground">Society</dt><dd>{membership.society_name}</dd></div>
        <div className="flex gap-4 px-4 py-3">
          <dt className="w-24 text-muted-foreground">Flats</dt>
          <dd>
            {(flats ?? []).map((f) => {
              const a = one(f.apartments as unknown as { number: string; buildings: Named | Named[] } | null);
              return <div key={f.id}>{a ? `${one(a.buildings)?.name ?? ""} · Flat ${a.number}` : "—"} <span className="text-muted-foreground">({String(f.occupancy).replace("_", " ")})</span></div>;
            })}
          </dd>
        </div>
      </dl>
      <a href="/app/complaints" className="block rounded-2xl border bg-card px-4 py-3 text-sm font-medium">My complaints</a>
      <EmailPreference enabled={emailOn} hasEmail={!!ctx.email} />
      <p className="text-xs text-muted-foreground">To change your flat or contact details, ask your society office.</p>
    </div>
  );
}
