"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { fail, type ActionResult } from "@/lib/actions";
import { DEMO_COOKIE, DEMO_ROLES, demoAllowed, type DemoRole } from "@/lib/demo";
import { DEMO_ACCOUNT, demoKey, prepareDemo } from "@/lib/demo-data";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/** Signs in as a made-up person. The role comes from a fixed list, never an email, and it does nothing without the private link or a separate test site. */
export async function demoSignIn(role: string): Promise<ActionResult> {
  if (!demoAllowed((await cookies()).get(DEMO_COOKIE)?.value) || !Object.hasOwn(DEMO_ROLES, role)) return fail("The demo is off.");
  if (!(await rateLimit(`demo:${await clientIp()}`, 40, 10 * 60_000))) return fail("Too many attempts. Please wait a few minutes and try again.");
  const who = role as DemoRole;
  try {
    await prepareDemo();
    const { error } = await (await createClient()).auth.verifyOtp({ type: "magiclink", token_hash: await demoKey(DEMO_ACCOUNT[who]) });
    if (error) throw error;
  } catch (e) {
    console.error("[demo]", e instanceof Error ? e.message : "failed");
    return fail("The demo couldn't open. Please try again.");
  }
  redirect(DEMO_ROLES[who].home);
}
