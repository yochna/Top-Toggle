import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { processEmailQueue, emailConfigured } from "@/lib/email/worker";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;
export const maxDuration = 60;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Email delivery worker. Called by Vercel Cron (or any scheduler) with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const counts = await processEmailQueue({ limit: 100, budgetMs: 45_000 });
    return NextResponse.json({ email: emailConfigured() ? "configured" : "pending_integration", ...counts });
  } catch (e) {
    console.error("[cron/notifications]", e);
    return NextResponse.json({ error: "worker failed" }, { status: 500 });
  }
}
