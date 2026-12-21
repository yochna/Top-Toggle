import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { homePathFor, requireUser } from "@/lib/auth/context";
import { ClaimButton } from "./claim-button";
import { signOut } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Almost there" };
export const dynamic = "force-dynamic";

export default async function NoAccessPage() {
  const ctx = await requireUser();
  const home = homePathFor(ctx);
  if (home !== "/no-access") redirect(home);
  const id = ctx.email ?? ctx.phone;
  return (
    <AuthShell title="You're signed in" subtitle="We just need your society office to add you.">
      <div className="space-y-4 text-sm">
        <p>
          We couldn't find <span className="font-medium">{id}</span> on any society's resident or technician list.
        </p>
        <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground">
          <li>Ask your society office to add you with this {ctx.email ? "email" : "mobile number"}.</li>
          <li>Once they have, tap the button below — no need to sign up again.</li>
        </ol>
        <ClaimButton />
        <form action={signOut}>
          <Button variant="ghost" className="w-full">Sign out</Button>
        </form>
      </div>
    </AuthShell>
  );
}
