import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { homePathFor, requireUser } from "@/lib/auth/context";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { switchAccount } from "@/app/(auth)/actions";

export const metadata: Metadata = { title: "Not a staff account" };
export const dynamic = "force-dynamic";

/** Where signed-in customers and Pros land when they open /admin, instead of a silent redirect. */
export default async function NotStaffPage() {
  const ctx = await requireUser();
  if (ctx.isStaff) redirect("/admin");
  return (
    <AuthShell title="This isn't a staff account" subtitle="The admin console opens only for accounts the business owner has added to the team.">
      <div className="space-y-4">
        <p className="rounded-2xl border bg-card px-4 py-3 text-sm">
          <span className="block text-muted-foreground">You&apos;re signed in as</span>
          <span className="break-all font-medium">{ctx.email ?? ctx.phone}</span>
          <span className="block text-muted-foreground">{ctx.pro ? "Pro account" : "Customer account"}</span>
        </p>
        <form action={switchAccount}><Button type="submit" size="lg" className="w-full">Sign in with a staff account</Button></form>
        <Button asChild size="lg" variant="outline" className="w-full"><Link href={homePathFor(ctx)}>{ctx.pro ? "Go to my Pro home" : "Go to my home page"}</Link></Button>
        <p className="text-sm text-muted-foreground">Need access? Ask an administrator to add this email under Team &amp; roles. A Pro account can&apos;t also be staff, so use a different email for that.</p>
      </div>
    </AuthShell>
  );
}
