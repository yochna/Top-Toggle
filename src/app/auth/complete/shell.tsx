import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Logo } from "@/components/brand/logo";

export function AuthShellClient({ failed }: { failed: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <Logo />
      {failed ? (
        <>
          <p className="text-sm text-muted-foreground">This link is invalid or has expired.</p>
          <Link href="/login" className="text-sm font-medium text-secondary-foreground underline">Back to sign in</Link>
        </>
      ) : (
        <p className="inline-flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Signing you in…</p>
      )}
    </div>
  );
}
