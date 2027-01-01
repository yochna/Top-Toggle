import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { processEmailQueue, emailConfigured } from "@/lib/email/worker";
import { createAdminClient } from "@/lib/supabase/admin";
import { reconcileGateway } from "@/lib/payments/service";
import { processPushQueue } from "@/lib/push/worker";
import { processThanks } from "@/lib/whatsapp/thanks";
import { answerWaiting } from "@/lib/whatsapp/service";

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

/**
 * Scheduled worker. Called by Vercel Cron (or any scheduler) with
 * `Authorization: Bearer $CRON_SECRET`. It (1) runs the job sweeper, which
 * alerts staff about requests nobody has approved, (2) checks online payments and refunds whose webhook never
 * came, (3) answers WhatsApp messages the webhook could not finish and deletes
 * chats older than 90 days, (4) deletes photo IDs nobody needs and the photos of finished jobs, then (5) sends queued phone alerts, thank-you messages and emails. Those normally go out right after
 * the action that raised them (lib/push/worker.ts); this catches the rest.
 */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const { data: sweep, error } = await createAdminClient().rpc("tt_sweep_jobs");
    if (error) throw new Error(`sweep: ${error.message}`);
    // Each integration is separate: one being down must not stop the others.
    const attempt = async <T,>(name: string, run: () => Promise<T>) => {
      try {
        return await run();
      } catch (e) {
        console.error(`[cron/notifications] ${name}`, e instanceof Error ? e.message : e);
        return { error: true as const };
      }
    };
    const payments = await attempt("payments", () => reconcileGateway(5));
    const whatsapp = await attempt("whatsapp", async () => {
      const r = await answerWaiting({ budgetMs: 10_000 });
      const { error: e2 } = await createAdminClient().rpc("tt_wa_purge");
      if (e2) throw new Error(e2.message);
      return r;
    });
    const thanks = await attempt("thanks", () => processThanks());
    const push = await attempt("push", () => processPushQueue());
    // Photo IDs from links that were removed, declined or never used.
    const files = await attempt("files", async () => {
      const db = createAdminClient();
      const { data, error: e3 } = await db.rpc("society_unused_files");
      if (e3) throw new Error(e3.message);
      const paths = (data ?? []) as string[];
      if (!paths.length) return 0;
      const { error: e4 } = await db.storage.from("pro-documents").remove(paths);
      if (e4) throw new Error(e4.message);
      return paths.length;
    });
    // Job photos, once the job is over and nothing about it is still open.
    const photos = await attempt("photos", async () => {
      const db = createAdminClient();
      let gone = 0;
      for (let i = 0; i < 5; i++) {
        const { data, error: e5 } = await db.rpc("booking_photos_to_delete");
        if (e5) throw new Error(e5.message);
        const paths = (data ?? []) as string[];
        if (!paths.length) break;
        const { error: e6 } = await db.storage.from("booking-media").remove(paths);
        if (e6) throw new Error(e6.message);
        // Only now, so a file that couldn't be deleted is tried again next time.
        const { error: e7 } = await db.rpc("booking_photos_deleted", { p_paths: paths });
        if (e7) throw new Error(e7.message);
        gone += paths.length;
      }
      return gone;
    });
    const counts = await processEmailQueue({ limit: 100, budgetMs: 20_000 });
    return NextResponse.json({ sweep, payments, whatsapp, thanks, push, files, photos, email: emailConfigured() ? "configured" : "pending_integration", ...counts });
  } catch (e) {
    console.error("[cron/notifications]", e);
    return NextResponse.json({ error: "worker failed" }, { status: 500 });
  }
}
