"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { Logo } from "@/components/brand/logo";
import { LiveAlerts } from "@/components/notifications/live-alerts";
import { Badge } from "./badge";
import { cn } from "@/lib/utils";
import { UserMenu, type ShellUser } from "./user-menu";

export type TabItem = { href: string; label: string; icon: IconName; badge?: Promise<number>; primary?: boolean };

/** Mobile-first app frame with a bottom tab bar (customers & Pros). */
export function MobileShell({
  tabs,
  user,
  title,
  subtitle,
  children,
}: {
  tabs: TabItem[];
  user: ShellUser;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  // Booking has its own Back and Continue; the tabs would only lead people away.
  const focused = pathname === "/app/book";
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-4">
          <Logo withText={false} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-[17px] font-extrabold leading-tight tracking-[-0.03em]">{title}</div>
            {subtitle && <div className="truncate text-xs text-muted-foreground">{subtitle}</div>}
          </div>
          <UserMenu user={user} compact />
        </div>
      </header>
      <LiveAlerts portal={tabs[0].href as "/app" | "/pro"} />
      <main className="mx-auto w-full max-w-3xl px-4 pb-28 pt-5">{children}</main>
      {!focused && <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 backdrop-blur" aria-label="Primary">
        <ul className="mx-auto grid max-w-3xl" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((t) => {
            const root = t.href.split("/").length <= 2;
            const active = root ? pathname === t.href : pathname.startsWith(t.href);
            return (
              <li key={t.href}>
                <Link
                  href={t.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex flex-col items-center gap-1 pb-1 pt-2.5 text-[11px] font-medium",
                    active ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {t.primary ? (
                    <span className={cn("-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-white shadow-[0_8px_20px_-6px_rgba(11,107,75,.7)] ring-4 ring-background transition-transform active:scale-95", active && "bg-brand-deep")}>
                      <Icon name={t.icon} className="h-6 w-6" />
                    </span>
                  ) : (
                    <Icon name={t.icon} className="h-[22px] w-[22px]" />
                  )}
                  {t.label}
                  {t.badge && <Badge count={t.badge} className="absolute left-1/2 top-1.5 ml-2 min-w-[18px] px-1 text-[10px] leading-[18px]" />}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>}
    </div>
  );
}
