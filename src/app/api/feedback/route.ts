import { NextResponse } from "next/server";
import { getContext } from "@/lib/auth/context";
import { submitFeedback } from "@/lib/feedback";
import { feedbackSchema, MAX_SCREENSHOT } from "@/lib/validation/feedback";

export const dynamic = "force-dynamic";
const no = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Feedback from anyone, signed in or not. The account comes from the session, never from the form. */
export async function POST(req: Request) {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return no("not allowed", 403);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_SCREENSHOT + 100_000) return no("That picture is over 4 MB. Choose a smaller one.", 413);
  const form = await req.formData().catch(() => null);
  if (!form) return no("Try again.");
  // A field people can't see. Only form-filling programs write in it.
  if (form.get("website")) return NextResponse.json({ reference: "FB" });
  const text = (k: string) => { const v = form.get(k); return typeof v === "string" ? v : undefined; };
  const p = feedbackSchema.safeParse({ kind: text("kind"), message: text("message"), name: text("name"), contact: text("contact"), page: text("page") });
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message, field: p.error.issues[0].path[0] }, { status: 400 });
  const file = form.get("screenshot");
  const shot = file instanceof File && file.size > 0 ? file : null;
  if (shot && shot.size > MAX_SCREENSHOT) return no("That picture is over 4 MB. Choose a smaller one.", 413);
  const ctx = await getContext();
  const r = await submitFeedback({ userId: ctx?.userId ?? null, ...p.data, screenshot: shot ? new Uint8Array(await shot.arrayBuffer()) : null });
  return r.ok ? NextResponse.json({ reference: r.reference }) : no(r.error, 429);
}
