import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { authHref } from "@/lib/auth/society-entry";
import { ResetForm } from "@/components/auth/simple-forms";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Choose a new password" };
export const dynamic = "force-dynamic";

export default async function ResetPage(props: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await props.searchParams;
  const { data } = await (await createClient()).auth.getUser();
  if (!data.user) redirect(authHref("/forgot-password", next));
  return (
    <AuthShell title="Choose a new password">
      <ResetForm next={next} />
    </AuthShell>
  );
}
