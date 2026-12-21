import type { Metadata } from "next";
import { Building2, ChevronRight } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { requireUser } from "@/lib/auth/context";
import { switchSociety } from "@/app/(auth)/actions";
import { portalsFor, PORTAL_LABEL } from "@/lib/auth/permissions";

export const metadata: Metadata = { title: "Choose society" };
export const dynamic = "force-dynamic";

export default async function SelectSocietyPage() {
  const ctx = await requireUser();
  return (
    <AuthShell title="Choose a society" subtitle="You belong to more than one. You can switch any time from the account menu.">
      <ul className="-m-2 divide-y">
        {ctx.memberships.map((m) => (
          <li key={m.society_id}>
            <form action={switchSociety.bind(null, m.society_id, "/go")}>
              <button className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-muted">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                  <Building2 className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{m.society_name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {portalsFor(m.permissions).map((p) => PORTAL_LABEL[p]).join(" · ") || "No access yet"}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </button>
            </form>
          </li>
        ))}
      </ul>
    </AuthShell>
  );
}
