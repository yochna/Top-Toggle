import { requireStaff } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { ActiveToggle, RoleToggle } from "@/components/admin/settings";

export const metadata = { title: "Team & roles" };

export default async function AdminTeam() {
  const ctx = await requireStaff("staff.manage");
  const s = await createClient();
  const [members, roles, links, perms] = await Promise.all([
    s.from("staff_members").select("user_id, is_active, title, created_at").order("created_at"),
    s.from("roles").select("id, key, name, description").order("name"),
    s.from("staff_roles").select("user_id, role_id"),
    s.from("role_permissions").select("role_id, permission_key"),
  ]);
  for (const r of [members, roles, links, perms]) if (r.error) throw new Error(r.error.message);
  const ids = (members.data ?? []).map((m) => m.user_id);
  const { data: people, error } = ids.length ? await s.from("profiles").select("id, full_name, email, phone").in("id", ids) : { data: [], error: null };
  if (error) throw new Error(error.message);
  const has = (u: string, r: string) => (links.data ?? []).some((l) => l.user_id === u && l.role_id === r);

  return (
    <div className="space-y-6">
      <PageHeader title="Team & roles" description="Staff use this console. Each role grants a set of permissions; the database enforces them." />
      <div tabIndex={0} role="region" aria-label="Team" className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr><th className="px-4 py-2.5 font-medium">Person</th>{(roles.data ?? []).map((r) => <th key={r.id} className="px-4 py-2.5 text-center font-medium">{r.name}</th>)}<th /></tr>
          </thead>
          <tbody className="divide-y">
            {(members.data ?? []).map((m) => {
              const p = people?.find((x) => x.id === m.user_id);
              const me = m.user_id === ctx.userId;
              return (
                <tr key={m.user_id}>
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{p?.full_name ?? p?.email ?? "—"} {me && <span className="text-muted-foreground">(you)</span>} {!m.is_active && <Badge tone="neutral">No access</Badge>}</div>
                    <div className="text-xs text-muted-foreground">{[p?.email, p?.phone].filter(Boolean).join(", ")}</div>
                  </td>
                  {(roles.data ?? []).map((r) => <td key={r.id} className="px-4 py-2.5 text-center"><RoleToggle label={`${r.name} for ${p?.full_name ?? p?.email ?? "this person"}`} userId={m.user_id} roleId={r.id} on={has(m.user_id, r.id)} disabled={me} /></td>)}
                  <td className="px-4 py-2.5 text-right">{!me && <ActiveToggle userId={m.user_id} active={m.is_active} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <section className="rounded-xl border bg-card p-5 text-sm">
        <h2 className="mb-2 font-semibold">Adding a team member</h2>
        <p className="text-muted-foreground">
          New staff are added from a trusted machine with the service-role key, so this page can&apos;t create staff accounts:
        </p>
        <pre tabIndex={0} className="mt-2 overflow-x-auto rounded-lg bg-muted px-3 py-2 text-xs">npm run bootstrap:admin -- person@example.com &quot;Full Name&quot;</pre>
        <p className="mt-2 text-muted-foreground">That makes them a super admin. Adjust their roles above afterwards. Staff accounts can&apos;t also be Pros.</p>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-bold">What each role can do</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {(roles.data ?? []).map((r) => (
            <div key={r.id} className="rounded-xl border bg-card p-4 text-sm">
              <div className="font-medium">{r.name}</div>
              {r.description && <p className="text-muted-foreground">{r.description}</p>}
              <div className="mt-2 flex flex-wrap gap-1">{(perms.data ?? []).filter((x) => x.role_id === r.id).map((x) => <Badge key={x.permission_key} tone="neutral">{x.permission_key}</Badge>)}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
