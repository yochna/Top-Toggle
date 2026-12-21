import { redirect } from "next/navigation";
import { homePathFor, requireUser } from "@/lib/auth/context";

export const dynamic = "force-dynamic";

/** Post-login router: sends each user to the right portal. */
export default async function GoPage() {
  const ctx = await requireUser();
  redirect(homePathFor(ctx));
}
