import Link from "next/link";
import { logPrivateView } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/context";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { one } from "@/lib/booking-detail";
import { fmtDateTime } from "@/lib/bookings";
import { cn } from "@/lib/utils";
import { whatsappConfig } from "@/lib/whatsapp/service";
import { aiConfigured } from "@/lib/whatsapp/assistant";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/misc";
import { WhatsAppReply } from "@/components/admin/whatsapp-reply";

export const metadata = { title: "WhatsApp" };

type Contact = { wa_id: string; user_id: string | null; human_since: string | null; opted_out_at: string | null; last_inbound_at: string | null; profiles: { full_name: string | null } | { full_name: string | null }[] | null };
type Message = { id: number; direction: "in" | "out"; sender: string; body: string; status: string; error: string | null; created_at: string };
const BY: Record<string, string> = { customer: "Customer", assistant: "Assistant (AI)", system: "Assistant", staff: "Team" };

export default async function WhatsAppInbox(props: { searchParams: Promise<{ c?: string }> }) {
  const searchParams = await props.searchParams;
  // Checked before the service client reads anything: these tables are closed to browsers.
  await requireStaff("support.chat");
  const on = whatsappConfig() !== null;
  const db = hasServiceRole() ? createAdminClient() : null;
  const { data, error } = db
    ? await db.from("whatsapp_contacts").select("wa_id, user_id, human_since, opted_out_at, last_inbound_at, profiles(full_name)").order("human_since", { ascending: true, nullsFirst: false }).order("last_inbound_at", { ascending: false }).limit(100)
    : { data: [], error: null };
  if (error) throw new Error(error.message);
  const contacts = (data ?? []) as unknown as Contact[];
  const current = contacts.find((c) => c.wa_id === searchParams.c) ?? null;
  let messages: Message[] = [];
  if (db && current) {
    await logPrivateView("whatsapp", current.user_id);
    const r = await db.from("whatsapp_messages").select("id, direction, sender, body, status, error, created_at").eq("wa_id", current.wa_id).order("id", { ascending: false }).limit(100);
    if (r.error) throw new Error(r.error.message);
    messages = (r.data ?? []) as Message[];
  }
  const name = (c: Contact) => one(c.profiles)?.full_name || `+${c.wa_id}`;

  return (
    <div className="space-y-5">
      <PageHeader title="WhatsApp" description="Chats that need a person come first. Messages are deleted after 90 days." />
      {!on && <p className="rounded-xl border bg-card px-4 py-3 text-sm">The WhatsApp assistant is off. Add the WhatsApp settings listed under Settings to turn it on.</p>}
      {on && !aiConfigured() && <p className="rounded-xl border bg-card px-4 py-3 text-sm">AI replies are off, so customers get a fixed menu.</p>}
      <div className="grid gap-4 md:grid-cols-[18rem_minmax(0,1fr)]">
        <ul className={cn("divide-y self-start overflow-hidden rounded-xl border bg-card", current && "hidden md:block")}>
          {contacts.length === 0 && <li className="px-4 py-8 text-center text-sm text-muted-foreground">No conversations yet.</li>}
          {contacts.map((c) => (
            <li key={c.wa_id}>
              <Link href={`/admin/whatsapp?c=${c.wa_id}`} aria-current={c.wa_id === current?.wa_id ? "true" : undefined} className={cn("block px-4 py-3 text-sm hover:bg-muted/50", c.wa_id === current?.wa_id && "bg-secondary")}>
                <span className="flex items-center justify-between gap-2"><span className="truncate font-medium">{name(c)}</span>{c.opted_out_at ? <Badge tone="neutral">Stopped</Badge> : c.human_since && <Badge tone="amber">Needs you</Badge>}</span>
                <span className="text-xs text-muted-foreground">{c.last_inbound_at ? fmtDateTime(c.last_inbound_at) : ""}</span>
              </Link>
            </li>
          ))}
        </ul>
        {current ? (
          <section className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4">
            <Link href="/admin/whatsapp" className="text-sm text-muted-foreground md:hidden">All chats</Link>
            <header className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{name(current)}</h2><span className="text-sm text-muted-foreground">+{current.wa_id}, {current.user_id ? "account connected" : "no account connected: don't share booking details"}</span></header>
            <ol tabIndex={0} aria-label="Messages" className="flex max-h-[55vh] flex-col-reverse gap-2 overflow-y-auto">
              {messages.map((m) => (
                <li key={m.id} className={cn("max-w-[85%] rounded-xl px-3 py-2 text-sm", m.direction === "in" ? "self-start bg-muted" : "self-end bg-brand-mint")}>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{BY[m.sender]}, {fmtDateTime(m.created_at)}{m.status === "failed" ? ", not delivered" : ""}</p>
                </li>
              ))}
            </ol>
            <WhatsAppReply key={current.wa_id} waId={current.wa_id} human={!!current.human_since} />
          </section>
        ) : contacts.length > 0 && <p className="hidden rounded-xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground md:block">Choose a chat.</p>}
      </div>
    </div>
  );
}
