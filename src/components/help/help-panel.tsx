"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { START_TOPICS, TOPICS, type HelpAnswer, type HelpLink, type Topic } from "@/lib/help/answers";
import { getHelpContext } from "@/lib/help/context";
import { screenQuestions } from "@/lib/help/screen";
import { cn } from "@/lib/utils";

type Line = { from: "you"; text: string } | ({ from: "help" } & HelpAnswer);

const URLS = /(https?:\/\/[^\s)>\]]+)/g;
/** Turns links to this site into real links. Anything else stays plain text. */
function Text({ children, onGo }: { children: string; onGo: () => void }) {
  return children.split(URLS).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
    const url = part.replace(/[.,!?]+$/, "");
    if (!url.startsWith(`${window.location.origin}/`)) return <Fragment key={i}>{part}</Fragment>;
    return <Fragment key={i}><Link href={url.slice(window.location.origin.length)} onClick={onGo} className="font-semibold text-brand-deep underline underline-offset-2">Open link</Link>{part.slice(url.length)}</Fragment>;
  });
}

function Go({ link, onGo }: { link: HelpLink; onGo: () => void }) {
  const cls = "inline-flex min-h-9 items-center rounded-full bg-primary px-4 text-sm font-semibold text-white hover:bg-brand-deep";
  return link.href.startsWith("/")
    ? <Link href={link.href} onClick={onGo} className={cls}>{link.label}</Link>
    : <a href={link.href} className={cls} {...(link.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{link.label}</a>;
}

export function HelpPanel({ open, onOpenChange, member }: { open: boolean; onOpenChange: (o: boolean) => void; member: boolean }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [toTeam, setToTeam] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const close = () => onOpenChange(false);

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [lines, busy]);

  async function ask(said: string, payload: { topic: Topic } | { person: string } | { message: string }) {
    if (busy) return;
    const history = lines.slice(-8).map((l) => ({ sender: l.from === "you" ? "customer" : "assistant", body: l.text.slice(0, 1500) }));
    setLines((l) => [...l, { from: "you", text: said }]);
    setText("");
    setToTeam(false);
    setBusy(true);
    let answer: HelpAnswer;
    try {
      const res = await fetch("/api/help", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify("message" in payload ? { ...payload, history, context: getHelpContext() } : payload) });
      const j = await res.json();
      answer = res.ok ? j : { text: j.error ?? "Couldn't get an answer. Try again." };
    } catch {
      answer = { text: "No connection. Check your internet and try again." };
    }
    setLines((l) => [...l, { from: "help", ...answer }]);
    setToTeam(!!answer.askPerson);
    setBusy(false);
    input.current?.focus();
  }
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (t) void ask(t, toTeam ? { person: t } : { message: t });
  };

  // Read when the panel draws: the page keeps it up to date.
  const context = open ? getHelpContext() : null;
  const here = context && !busy && !toTeam ? screenQuestions(context) : [];
  const last = lines[lines.length - 1];
  const topics = !last ? (here.length ? ["person" as const] : START_TOPICS[member ? "customer" : "visitor"]) : last.from === "help" && !busy && !toTeam ? last.topics ?? [] : [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="h-[85dvh] gap-0 overflow-hidden p-0 sm:bottom-6 sm:left-auto sm:right-6 sm:top-auto sm:h-[min(620px,85dvh)] sm:max-w-[400px] sm:translate-x-0 sm:translate-y-0"
        onOpenAutoFocus={(e) => { e.preventDefault(); if (window.matchMedia("(min-width: 640px)").matches) input.current?.focus(); }}
      >
        <div className="border-b px-5 pb-3.5 pt-4 pr-12">
          <DialogTitle className="font-display text-lg font-bold">Help</DialogTitle>
          <DialogDescription>Automated answers. Please don&apos;t type phone numbers or addresses.</DialogDescription>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto bg-background px-4 py-4" role="log" aria-live="polite" aria-busy={busy}>
          {!lines.length && <p className="font-display text-xl font-bold leading-snug tracking-[-0.02em]">{here.length ? "Ask about this step" : "What do you need help with?"}</p>}
          {lines.map((l, i) => l.from === "you" ? (
            <p key={i} className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-brand-deep px-4 py-2.5 text-sm text-white">{l.text}</p>
          ) : (
            <div key={i} className="max-w-[92%] space-y-3 rounded-2xl rounded-bl-md border bg-card px-4 py-3 text-sm">
              <p className="whitespace-pre-line break-words"><Text onGo={close}>{l.text}</Text></p>
              {!!l.links?.length && <div className="flex flex-wrap gap-2">{l.links.map((k) => <Go key={k.href} link={k} onGo={close} />)}</div>}
            </div>
          ))}
          {busy && <p className="w-fit animate-pulse rounded-2xl border bg-card px-4 py-2.5 text-sm text-muted-foreground motion-reduce:animate-none">Looking…</p>}
          {here.length > 0 && (!last || last.from === "help") && (
            <div className="flex flex-wrap gap-2 pt-1">
              {here.map((q) => <button key={q} type="button" onClick={() => ask(q, { message: q })} className="min-h-10 rounded-full border border-primary bg-secondary px-4 text-left text-sm font-medium text-brand-deep hover:bg-brand-mint">{q}</button>)}
            </div>
          )}
          {topics.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {topics.map((t) => <button key={t} type="button" onClick={() => ask(TOPICS[t], { topic: t })} className="min-h-10 rounded-full border border-primary/30 bg-card px-4 text-sm font-medium text-brand-deep hover:border-primary hover:bg-secondary">{TOPICS[t]}</button>)}
            </div>
          )}
          <div ref={end} />
        </div>
        <form onSubmit={send} className={cn("border-t bg-card px-3 pb-safe pt-3", toTeam && "bg-secondary")}>
          <div className="flex items-center gap-2">
            <input ref={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} aria-label={toTeam ? "Message to our team" : "Your question"} placeholder={toTeam ? "Message to our team" : "Type your question"}
              className="h-11 min-w-0 flex-1 rounded-full border border-input bg-card px-4 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm" />
            <Button type="submit" size="icon" className="h-11 w-11 shrink-0" disabled={!text.trim() || busy} aria-label={toTeam ? "Send to our team" : "Send"}><SendHorizontal className="h-5 w-5" /></Button>
          </div>
          {lines.length > 0 && !toTeam && (
            <button type="button" disabled={busy} onClick={() => ask(TOPICS.person, { topic: "person" })} className="mt-1 min-h-9 px-2 text-xs font-medium text-muted-foreground underline underline-offset-4 disabled:opacity-50">Talk to a person</button>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
