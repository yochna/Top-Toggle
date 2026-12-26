import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { homePathFor, requireUser } from "@/lib/auth/context";
import { getMySocietyRequest, listSocieties } from "@/lib/societies";
import { AuthShell } from "@/components/auth/auth-shell";
import { AutoRefresh } from "@/components/booking/auto-refresh";
import { SocietyAccessForm } from "@/components/society/access-form";
import { Button } from "@/components/ui/button";
import { dispatchWhatsAppNumber, waMeLink } from "@/lib/waLinks";
import { switchToSocietyAccount } from "@/app/(auth)/actions";

export const metadata: Metadata = { title: "Society access" };
export const dynamic = "force-dynamic";

/** Where everyone else lands after Society Admin Login. The role comes from the database, never from the link they used. */
export default async function NotSocietyPage() {
  const ctx = await requireUser();
  if (ctx.societies.length) redirect("/society");
  const account = (
    <p className="rounded-2xl border bg-card px-4 py-3 text-sm">
      <span className="block text-muted-foreground">You&apos;re signed in as</span>
      <span className="break-all font-medium">{ctx.email ?? ctx.phone}</span>
    </p>
  );
  const another = <form action={switchToSocietyAccount}><Button type="submit" size="lg" variant="outline" className="w-full">Use another account</Button></form>;

  // Staff and Pros can't be society admins, so asking would only fail.
  if (ctx.isStaff || (ctx.pro && ctx.pro.status !== "deactivated")) {
    const kind = ctx.isStaff ? "Tap & Toggle team" : "Pro";
    return (
      <AuthShell title={`This is a ${kind} account`} subtitle={`A society admin needs a separate account with a different email, so nobody checks their own work.`}>
        <div className="space-y-4">
          {account}
          {another}
          <Button asChild size="lg" className="w-full"><Link href={ctx.can("societies.manage") ? "/admin/societies" : homePathFor(ctx)}>{ctx.can("societies.manage") ? "Manage societies in Admin" : "Go to my home page"}</Link></Button>
        </div>
      </AuthShell>
    );
  }

  const request = await getMySocietyRequest(ctx.userId);
  if (request?.status === "pending") {
    const whatsapp = waMeLink(dispatchWhatsAppNumber(), `Hi Tap & Toggle, I asked to be the society admin for ${request.name}. My account is ${ctx.email ?? ""}.`);
    return (
      <AuthShell title="We're checking your request" subtitle={`You asked to manage ${request.name}. When we approve it, your society's page opens here by itself.`}>
        <AutoRefresh seconds={20} />
        <div className="space-y-4">
          {account}
          <p className="text-sm text-muted-foreground">You can close this page. Next time, sign in with the same email.</p>
          {whatsapp && <Button asChild size="lg" className="w-full"><a href={whatsapp} target="_blank" rel="noopener noreferrer">Message us on WhatsApp</a></Button>}
          {another}
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Which society do you manage?" subtitle="Fill this in once. We check it, then your society's page opens.">
      <div className="space-y-4">
        {request?.status === "rejected" && <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><span className="block font-semibold">Your last request for {request.name} wasn&apos;t approved</span>{request.reason}</p>}
        <SocietyAccessForm societies={await listSocieties()} name={ctx.profile?.full_name ?? ""} phone={ctx.profile?.phone ?? ctx.phone ?? ""} />
        <div className="space-y-3 border-t pt-4">
          {account}
          {another}
          <Button asChild size="lg" variant="ghost" className="w-full"><Link href={homePathFor(ctx)}>I want to book a repair</Link></Button>
        </div>
      </div>
    </AuthShell>
  );
}
