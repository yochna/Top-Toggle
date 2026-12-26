import { redirect } from "next/navigation";
import { homePathFor, requireUser } from "@/lib/auth/context";
import { PORTAL_HOME } from "@/lib/auth/permissions";
import { getMySocietyRequest } from "@/lib/societies";

export const dynamic = "force-dynamic";

/** Post-login router: sends each user to the right portal. */
export default async function GoPage() {
  const ctx = await requireUser();
  const home = homePathFor(ctx);
  // Someone waiting to manage a society came for that, not to book a repair.
  if (home === PORTAL_HOME.customer && (await getMySocietyRequest(ctx.userId))?.status === "pending") redirect("/not-society");
  redirect(home);
}
