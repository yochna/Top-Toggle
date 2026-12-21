import Link from "next/link";
import { Logo } from "@/components/brand/logo";

export const dynamic = "force-dynamic";

export default function JoinLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b bg-card/95">
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-4">
          <Link href="/" aria-label="Tap & Toggle home"><Logo /></Link>
          <Link href="/go" className="text-sm text-muted-foreground hover:text-foreground">Exit</Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl px-4 pb-16 pt-6">{children}</main>
    </div>
  );
}
