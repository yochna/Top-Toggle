"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { authorize } from "@/lib/auth/authorize";
import { fail, fromDbError, type ActionResult } from "@/lib/actions";

export async function updateMyName(name: unknown): Promise<ActionResult> {
  const a = await authorize();
  if (!a.ok) return fail(a.error);
  const v = String(name ?? "").trim();
  if (v.length < 2 || v.length > 120) return fail("Enter your name (2 to 120 characters).");
  const { error } = await (await createClient()).from("profiles").update({ full_name: v }).eq("id", a.ctx.userId);
  if (error) return fromDbError(error);
  revalidatePath("/", "layout");
  return { ok: true, message: "Name saved." };
}
