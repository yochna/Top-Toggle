"use server";

import { z } from "zod";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, type ActionResult } from "@/lib/actions";
import { pushPublicKey } from "@/lib/push/worker";
import { createClient } from "@/lib/supabase/server";

const device = z.object({ endpoint: z.string().url().max(1000), p256dh: z.string().max(100), auth: z.string().max(40) });

/** The site's public key, or null while phone alerts aren't available. */
export async function getPushKey(): Promise<string | null> {
  return (await authorize()).ok ? pushPublicKey() : null;
}

export async function savePushDevice(input: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = device.safeParse(input);
  if (!p.success) return fail("This browser's alerts aren't supported.");
  const { error } = await (await createClient()).rpc("save_push_subscription", { p_endpoint: p.data.endpoint, p_p256dh: p.data.p256dh, p_auth: p.data.auth });
  return error ? fromDbError(error) : { ok: true };
}

export async function removePushDevice(endpoint: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const p = z.string().max(1000).safeParse(endpoint);
  if (!p.success) return fail("Invalid request.");
  const { error } = await (await createClient()).rpc("remove_push_subscription", { p_endpoint: p.data });
  return error ? fromDbError(error) : { ok: true };
}
