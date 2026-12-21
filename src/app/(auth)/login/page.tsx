import Link from "next/link";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: { searchParams: { next?: string; error?: string } }) {
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to request a repair, follow your Pro, or pick up work."
      footer={<>New here? <Link href="/signup" className="font-medium text-secondary-foreground hover:underline">Create an account</Link></>}
    >
      <LoginForm next={searchParams.next} error={searchParams.error} />
    </AuthShell>
  );
}
