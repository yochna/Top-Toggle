"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { Menu } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { UserMenu, type ShellUser } from "./user-menu";

export type NavItem = { href: string; label: string; icon: IconName; soon?: boolean; badge?: number };
export type NavGroup = { label?: string; items: NavItem[] };

function NavList({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-5 px-3">
      {groups.map((g, i) => (
        <div key={i}>
          {g.label && <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{g.label}</div>}
          <ul className="space-y-0.5">
            {g.items.map((item) => {
              const root = item.href.split("/").length <= 2;
              const active = root ? pathname === item.href : pathname === item.href || pathname.startsWith(item.href + "/");
              if (item.soon) {
                return (
                  <li key={item.href}>
                    <span className="flex cursor-not-allowed items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground/70" title="Coming in a later release">
                      <Icon name={item.icon} className="h-4 w-4" />
                      <span className="flex-1">{item.label}</span>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">Soon</span>
                    </span>
                  </li>
                );
              }
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active ? "bg-secondary text-secondary-foreground" : "text-foreground/75 hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon name={item.icon} className={cn("h-4 w-4", active ? "text-primary" : "text-muted-foreground")} />
                    <span className="flex-1">{item.label}</span>
                    {!!item.badge && <span className="min-w-[20px] rounded-full bg-primary px-1.5 text-center text-[11px] font-semibold leading-5 text-white">{item.badge > 99 ? "99+" : item.badge}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function AdminShell({
  groups,
  user,
  contextLabel,
  contextSub,
  children,
}: {
  groups: NavGroup[];
  user: ShellUser;
  contextLabel: string;
  contextSub?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const sidebarHeader = (
    <div className="px-6 pb-5 pt-5">
      <Logo />
      <div className="mt-5 rounded-lg border bg-background px-3 py-2.5">
        <div className="truncate text-sm font-semibold">{contextLabel}</div>
        {contextSub && <div className="truncate text-xs text-muted-foreground">{contextSub}</div>}
      </div>
    </div>
  );
  return (
    <div className="min-h-dvh bg-background lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col overflow-y-auto border-r bg-card pb-6 lg:flex">
        {sidebarHeader}
        <NavList groups={groups} />
      </aside>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent side="right" className="left-0 right-auto max-w-[18rem] p-0 sm:rounded-l-none sm:rounded-r-2xl">
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          {sidebarHeader}
          <NavList groups={groups} onNavigate={() => setOpen(false)} />
        </DialogContent>
      </Dialog>

      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-card/95 px-4 backdrop-blur sm:px-6">
        <button className="-ml-1 rounded-md p-2 hover:bg-muted lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation">
          <Menu className="h-5 w-5" />
        </button>
        <div className="truncate text-sm font-medium text-muted-foreground lg:hidden">{contextLabel}</div>
        <div className="ml-auto flex items-center gap-2">
          <UserMenu user={user} />
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
    </div>
  );
}
