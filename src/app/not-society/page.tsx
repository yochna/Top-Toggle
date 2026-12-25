import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { homePathFor, requireUser } from "@/lib/auth/context";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";
import { switchToSocietyAccount } from "@/app/(auth)/actions";

export const metadata: Metadata = { title: "Society access" };
export const dynamic = "force-dynamic";

/** Where everyone else lands after Society Admin Login. The role comes from the database, never from the link they used. */
export default async function NotSocietyPage() {
  const ctx = await requireUser();
  if (ctx.societies.length) redirect("/society");
  const whatsapp = waMeLink(dispatchWhatsAppNumber(), `Hi Tap & Toggle, please link my account ${ctx.email ?? ctx.phone ?? ""} as society admin. My society is: `);
  return (
    <AuthShell title="This account isn't linked to a society yet" subtitle="Tap & Toggle links each society admin by hand, so nobody can approve Pros for a society they don't manage.">
      <div className="space-y-4">
        <p className="rounded-2xl border bg-card px-4 py-3 text-sm">
          <span className="block text-muted-foreground">You&apos;re signed in as</span>
          <span className="break-all font-medium">{ctx.email ?? ctx.phone}</span>
        </p>
        <ol className="space-y-2 text-sm">
          {["Tell Tap & Toggle this email and your society's name.", "We check that you manage the society, then link this account.", "Come back here. Your society's page opens."].map((s, i) => (
            <li key={s} className="flex gap-3"><span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground">{i + 1}</span><span className="pt-0.5">{s}</span></li>
          ))}
        </ol>
        {whatsapp && <Button asChild size="lg" className="w-full"><a href={whatsapp} target="_blank" rel="noopener noreferrer">Ask for access on WhatsApp</a></Button>}
        <Button asChild size="lg" variant={whatsapp ? "outline" : "default"} className="w-full"><a href="/society">Open my society</a></Button>
        <form action={switchToSocietyAccount}><Button type="submit" size="lg" variant="outline" className="w-full">Sign in with another account</Button></form>
        <Button asChild size="lg" variant="ghost" className="w-full"><Link href={homePathFor(ctx)}>Go to my home page</Link></Button>
        <p className="text-sm text-muted-foreground">A Pro or staff account can&apos;t also be a society admin, so use a different email for that.</p>
      </div>
    </AuthShell>
  );
}
