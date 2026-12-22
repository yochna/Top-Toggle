"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, PenLine, Search } from "lucide-react";
import { bookHref } from "@/lib/book-link";
import { cn } from "@/lib/utils";

export type SearchItem = { serviceId: string; service: string; issueId: string; issue: string; price: string | null };

/** Finds a job in the live catalogue and opens the booking form with it chosen. */
export function ServiceSearch({ items }: { items: SearchItem[] }) {
  const router = useRouter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);

  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((i) => { const t = `${i.service} ${i.issue}`.toLowerCase(); return words.every((w) => t.includes(w)); }).slice(0, 6);
  }, [items, q]);
  // The last row always works: people can describe anything.
  const count = found.length + 1;

  function go(i: number) {
    setOpen(false);
    const hit = found[i];
    router.push(hit ? bookHref(hit.serviceId, hit.issueId) : "/app/book");
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setAt((n) => (e.key === "ArrowDown" ? (n + 1) % count : (n <= 0 ? count : n) - 1));
    } else if (e.key === "Escape") {
      setOpen(false);
      setAt(-1);
    }
  }

  return (
    <form
      role="search"
      className="relative max-w-xl"
      onSubmit={(e) => { e.preventDefault(); if (at >= 0) go(at); else if (q.trim()) go(0); else { input.current?.focus(); setOpen(true); } }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); setAt(-1); } }}
    >
      <div className="flex items-center gap-2 rounded-full border border-brand-navy/10 bg-white p-1.5 pl-5 shadow-lift transition-shadow focus-within:ring-4 focus-within:ring-brand-green/20">
        <Search className="h-5 w-5 shrink-0 text-brand-green" aria-hidden />
        <input
          ref={input}
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setAt(-1); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          placeholder="What needs repair?"
          aria-label="What needs repair?"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && at >= 0 ? `${id}-${at}` : undefined}
          autoComplete="off"
          className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-brand-muted"
        />
        <button type="submit" className="inline-flex h-12 shrink-0 items-center gap-2 rounded-full bg-brand-deep px-5 text-[15px] font-semibold text-white transition-colors hover:bg-brand-forest focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-green/40 sm:px-7">
          <span className="hidden sm:inline">Search</span><ArrowRight className="h-4 w-4" aria-hidden /><span className="sr-only sm:hidden">Search</span>
        </button>
      </div>
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label="Repairs" className="absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-3xl border bg-white p-2 text-left shadow-lift animate-in fade-in-0 slide-in-from-top-2">
          {found.map((f, i) => (
            <li key={f.issueId} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseEnter={() => setAt(i)} onMouseDown={(e) => { e.preventDefault(); go(i); }}
              className={cn("flex cursor-pointer items-center gap-3 rounded-2xl px-4 py-2.5", i === at && "bg-secondary")}>
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{f.issue}</span><span className="block text-xs text-muted-foreground">{f.service}</span></span>
              {f.price && <span className="shrink-0 text-sm font-semibold tabular-nums text-brand-deep">{f.price}</span>}
            </li>
          ))}
          <li id={`${id}-${found.length}`} role="option" aria-selected={at === found.length} onMouseEnter={() => setAt(found.length)} onMouseDown={(e) => { e.preventDefault(); go(found.length); }}
            className={cn("flex cursor-pointer items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium", found.length > 0 && "mt-1 border-t", at === found.length && "bg-secondary")}>
            <PenLine className="h-4 w-4 text-brand-green" aria-hidden />{found.length ? "Something else? Describe it" : "Not on our list. Describe it in your own words"}
          </li>
        </ul>
      )}
    </form>
  );
}
