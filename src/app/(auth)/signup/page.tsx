import Link from "next/link";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { authHref, forInvite, forSociety } from "@/lib/auth/society-entry";
import { SignUpForm } from "@/components/auth/simple-forms";

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage(props: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await props.searchParams;
  const society = forSociety(next);
  return (
    <AuthShell
      title={society ? "Create your society admin account" : forInvite(next) ? "Create your Pro account" : "Create your account"}
      subtitle={society ? "Next, tell us which society you manage. We check it and let you in." : forInvite(next) ? "Your society added you. Create your account, and we fill in what they told us." : "One account to tell us what needs repair. Pros sign up from the same place."}
      footer={<>Already have an account? <Link href={authHref("/login", next)} className="font-medium text-secondary-foreground hover:underline">Sign in</Link></>}
    >
      <SignUpForm next={next} />
    </AuthShell>
  );
}
