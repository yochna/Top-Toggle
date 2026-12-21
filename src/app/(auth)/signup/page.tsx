import Link from "next/link";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignUpForm } from "@/components/auth/simple-forms";

export const metadata: Metadata = { title: "Create account" };

export default function SignUpPage() {
  return (
    <AuthShell
      title="Create your account"
      subtitle="One account to post jobs. Pros apply from the same account."
      footer={<>Already have an account? <Link href="/login" className="font-medium text-secondary-foreground hover:underline">Sign in</Link></>}
    >
      <SignUpForm />
    </AuthShell>
  );
}
