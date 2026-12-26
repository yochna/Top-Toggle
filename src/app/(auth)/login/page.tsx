import { cookies } from "next/headers";
import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Building2 } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { DemoLogin } from "@/components/auth/demo-login";
import { LoginForm } from "@/components/auth/login-form";
import { DEMO_COOKIE, DEMO_ROLES, demoAllowed } from "@/lib/demo";
import { authHref, forSociety } from "@/lib/auth/society-entry";

type Query = Promise<{ next?: string; error?: string }>;

export async function generateMetadata(props: { searchParams: Query }): Promise<Metadata> {
  return { title: forSociety((await props.searchParams).next) ? "Society Admin Login" : "Sign in" };
}

const link = "font-medium text-secondary-foreground hover:underline";

// The first demo sign-in makes its data.
export const maxDuration = 60;

export default async function LoginPage(props: { searchParams: Query }) {
  const { next, error } = await props.searchParams;
  const demo = demoAllowed((await cookies()).get(DEMO_COOKIE)?.value) && <DemoLogin roles={Object.entries(DEMO_ROLES).map(([key, r]) => ({ key, label: r.label, hint: r.hint }))} />;
  if (forSociety(next)) {
    return (
      <AuthShell
        title="Society Admin Login"
        subtitle="Check and approve the Pros who may work in your society."
        footer={<div className="space-y-2">
          <p>No account yet? <Link href={authHref("/signup", next)} className={link}>Create an account</Link> and tell us which society you manage.</p>
          <p>Not a society admin? <Link href="/login" className={link}>Go to the normal sign in</Link></p>
        </div>}
      >
        {demo}<LoginForm next={next} error={error} />
      </AuthShell>
    );
  }
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to request a repair, follow your Pro, or pick up work."
      footer={<div className="space-y-5">
        <p>New here? <Link href="/signup" className={link}>Create an account</Link></p>
        <Link href="/society" className="flex min-h-14 items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-mint text-brand-deep"><Building2 className="h-5 w-5" aria-hidden /></span>
          <span className="flex-1"><span className="block font-semibold text-foreground">Society Admin Login</span><span className="block">For the person who approves Pros in a society</span></span>
          <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
        </Link>
      </div>}
    >
      {demo}<LoginForm next={next} error={error} />
    </AuthShell>
  );
}
