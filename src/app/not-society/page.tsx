import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { homePathFor, requireUser } from "@/lib/auth/context";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { switchToSocietyAccount } from "@/app/(auth)/actions";

export const metadata: Metadata = { title: "Not a society admin account" };
export const dynamic = "force-dynamic";

/** Where everyone else lands after Society Admin Login. The role comes from the database, never from the link they used. */
export default async function NotSocietyPage() {
  const ctx = await requireUser();
  if (ctx.societies.length) redirect("/society");
  return (
    <AuthShell title="This isn't a society admin account" subtitle="The society pages open only for accounts Tap & Toggle has added to a society.">
      <div className="space-y-4">
        <p className="rounded-2xl border bg-card px-4 py-3 text-sm">
          <span className="block text-muted-foreground">You&apos;re signed in as</span>
          <span className="break-all font-medium">{ctx.email ?? ctx.phone}</span>
        </p>
        <form action={switchToSocietyAccount}><Button type="submit" size="lg" className="w-full">Sign in with another account</Button></form>
        <Button asChild size="lg" variant="outline" className="w-full"><Link href={homePathFor(ctx)}>Go to my home page</Link></Button>
        <p className="text-sm text-muted-foreground">Need access? Ask Tap &amp; Toggle to add this email to your society. A Pro or staff account can&apos;t also be a society admin, so use a different email for that.</p>
      </div>
    </AuthShell>
  );
}
