import Link from "next/link";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { authHref } from "@/lib/auth/society-entry";
import { ForgotForm } from "@/components/auth/simple-forms";

export const metadata: Metadata = { title: "Reset password" };

export default async function ForgotPage(props: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await props.searchParams;
  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a secure link." footer={<Link href={authHref("/login", next)} className="hover:underline">Back to sign in</Link>}>
      <ForgotForm next={next} />
    </AuthShell>
  );
}
