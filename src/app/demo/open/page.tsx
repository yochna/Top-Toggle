import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AuthShell } from "@/components/auth/auth-shell";
import { DemoLogin } from "@/components/auth/demo-login";
import { DEMO_COOKIE, DEMO_ROLES, demoAllowed } from "@/lib/demo";

export const metadata: Metadata = { title: "Demo", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
// The first tap makes the demo data.
export const maxDuration = 60;

/** Four buttons and nothing to fill in. */
export default async function DemoPage() {
  if (!demoAllowed((await cookies()).get(DEMO_COOKIE)?.value)) {
    return <AuthShell title="This demo link isn't complete" subtitle="Open the full demo link you were given, including the part after code=."><p className="text-sm text-muted-foreground">Nothing here needs a password. If the link still doesn&apos;t work, the demo has been switched off.</p></AuthShell>;
  }
  return (
    <AuthShell title="Open the demo as" subtitle="Made-up people, no password. To switch, open your demo link again.">
      <DemoLogin roles={Object.entries(DEMO_ROLES).map(([key, r]) => ({ key, label: r.label, hint: r.hint }))} />
    </AuthShell>
  );
}
