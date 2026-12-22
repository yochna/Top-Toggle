import Link from "next/link";
import { ChevronRight, MapPin, MessageSquareWarning, Wrench } from "lucide-react";
import { requireCustomer } from "@/lib/auth/context";
import { emailEnabled } from "@/lib/notifications";
import { getPublicSettings } from "@/lib/customer";
import { EmailPreference } from "@/components/notifications/email-preference";
import { PhoneAlertsSetting } from "@/components/notifications/phone-alerts";
import { WhatsAppLink } from "@/components/account/whatsapp-link";
import { createClient } from "@/lib/supabase/server";
import { dispatchWhatsAppNumber, toWhatsAppNumber } from "@/lib/waLinks";
import { whatsappConfig } from "@/lib/whatsapp/service";
import { NameForm } from "@/components/account/name-form";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  const ctx = await requireCustomer();
  const [emailOn, settings] = await Promise.all([emailEnabled(ctx.userId), getPublicSettings()]);
  const waNumber = whatsappConfig() ? toWhatsAppNumber(dispatchWhatsAppNumber()) : "";
  const { data: wa } = waNumber ? await (await createClient()).rpc("my_whatsapp_link") : { data: null };
  const links = [
    { href: "/app/addresses", label: "Saved addresses", icon: MapPin },
    { href: "/app/complaints", label: "My complaints", icon: MessageSquareWarning },
    { href: ctx.pro ? "/pro" : "/pro/join", label: ctx.pro ? "Open the Pro app" : "Work with us as a Pro", icon: Wrench },
  ];
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em]">Account</h1>
      <section className="space-y-3 rounded-2xl border bg-card p-4">
        <NameForm initial={ctx.profile?.full_name ?? ""} />
        <dl className="space-y-1 text-sm">
          <div className="flex gap-3"><dt className="w-14 text-muted-foreground">Email</dt><dd className="break-all">{ctx.email ?? "Not added"}</dd></div>
          <div className="flex gap-3"><dt className="w-14 text-muted-foreground">Phone</dt><dd>{ctx.phone ?? "Not added"}</dd></div>
        </dl>
      </section>
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="flex items-center gap-3 px-4 py-3.5 text-sm font-medium hover:bg-muted/50">
              <l.icon className="h-4 w-4 text-primary" aria-hidden /><span className="flex-1">{l.label}</span><ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {waNumber && <WhatsAppLink linkedTo={(wa as { linked_to: string | null } | null)?.linked_to ?? null} number={waNumber} />}
      <PhoneAlertsSetting />
      <EmailPreference enabled={emailOn} hasEmail={!!ctx.email} />
      {(settings.supportPhone || settings.supportEmail) && (
        <p className="text-sm text-muted-foreground">
          Need help? {settings.supportPhone && <a className="underline" href={`tel:${settings.supportPhone}`}>{settings.supportPhone}</a>}
          {settings.supportPhone && settings.supportEmail && " · "}
          {settings.supportEmail && <a className="underline" href={`mailto:${settings.supportEmail}`}>{settings.supportEmail}</a>}
        </p>
      )}
    </div>
  );
}
