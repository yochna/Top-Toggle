"use client";

import Link from "next/link";
import { Building2, Check, Download, LayoutGrid, LogOut, User } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOut, switchSociety } from "@/app/(auth)/actions";
import { initials } from "@/lib/utils";
import { useInstallPrompt } from "@/components/pwa/use-install-prompt";

export type ShellUser = {
  name: string;
  email: string | null;
  societies: { id: string; name: string }[];
  activeSocietyId: string | null;
  portals: { href: string; label: string; current: boolean }[];
  isPlatformAdmin: boolean;
  profileHref?: string;
};

export function UserMenu({ user, compact }: { user: ShellUser; compact?: boolean }) {
  const install = useInstallPrompt();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex items-center gap-2 rounded-full p-0.5 pr-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring sm:pr-2"
        aria-label="Account menu"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-sm font-semibold text-secondary-foreground">
          {initials(user.name)}
        </span>
        {!compact && <span className="hidden max-w-[10rem] truncate text-sm font-medium sm:block">{user.name}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <DropdownMenuLabel>
          <div className="truncate text-sm font-medium text-foreground">{user.name}</div>
          {user.email && <div className="truncate">{user.email}</div>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {user.profileHref && (
          <DropdownMenuItem asChild>
            <Link href={user.profileHref}><User />Profile</Link>
          </DropdownMenuItem>
        )}
        {user.portals.length > 1 &&
          user.portals.map((p) => (
            <DropdownMenuItem key={p.href} asChild>
              <Link href={p.href}>
                <LayoutGrid />
                <span className="flex-1">{p.label}</span>
                {p.current && <Check className="!text-primary" />}
              </Link>
            </DropdownMenuItem>
          ))}
        {user.isPlatformAdmin && (
          <DropdownMenuItem asChild>
            <Link href="/platform"><LayoutGrid />Platform admin</Link>
          </DropdownMenuItem>
        )}
        {user.societies.length > 1 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Society</DropdownMenuLabel>
            {user.societies.map((s) => (
              <DropdownMenuItem key={s.id} onSelect={() => switchSociety(s.id, "/go")}>
                <Building2 />
                <span className="flex-1 truncate">{s.name}</span>
                {s.id === user.activeSocietyId && <Check className="!text-primary" />}
              </DropdownMenuItem>
            ))}
          </>
        )}
        <DropdownMenuSeparator />
        {install.canInstall && (
          <DropdownMenuItem onSelect={() => install.prompt()}>
            <Download />Install app
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => signOut()}>
          <LogOut />Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
