import Link from "next/link";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { authHref, forSociety } from "@/lib/auth/society-entry";
import { SignUpForm } from "@/components/auth/simple-forms";

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage(props: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await props.searchParams;
  const society = forSociety(next);
  return (
    <AuthShell
      title={society ? "Create your society admin account" : "Create your account"}
      subtitle={society ? "After this, Tap & Toggle checks who you are and connects the account to your society." : "One account to tell us what needs repair. Pros sign up from the same place."}
      footer={<>Already have an account? <Link href={authHref("/login", next)} className="font-medium text-secondary-foreground hover:underline">Sign in</Link></>}
    >
      <SignUpForm next={next} />
    </AuthShell>
  );
}
