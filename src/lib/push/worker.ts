import "server-only";
import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { publicEnv } from "@/lib/env";
import { processThanks } from "@/lib/whatsapp/thanks";
import { emailConfigured, processEmailQueue } from "@/lib/email/worker";

type Keys = { public_key: string; private_key: string };
type Device = { endpoint: string; p256dh: string; auth: string };
type Claimed = { delivery_id: string; event: string; title: string; body: string; link: string | null; devices: Device[] };

/** Only the browsers' own push services. The database enforces the same list. */
const PUSH_HOST = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
// The table or function doesn't exist until migration 20261231001000 runs.
const notInstalled = (e: { code?: string } | null) => ["PGRST202", "PGRST205", "42P01"].includes(e?.code ?? "");

let cached: Keys | null = null;

/** This site's push key pair, made on first use. Null while the migration is missing. */
async function pushKeys(): Promise<Keys | null> {
  if (cached || !hasServiceRole()) return cached;
  const db = createAdminClient();
  const read = () => db.from("push_keys").select("public_key, private_key").maybeSingle();
  let { data, error } = await read();
  if (!error && !data) {
    const k = generateVAPIDKeys();
    // Another server may have made one first; whichever is stored wins.
    await db.from("push_keys").upsert({ id: true, public_key: k.publicKey, private_key: k.privateKey }, { onConflict: "id", ignoreDuplicates: true });
    ({ data, error } = await read());
  }
  if (error) {
    if (!notInstalled(error)) console.error("[push] keys", error.message);
    return null;
  }
  return (cached = data);
}

export const pushPublicKey = async () => (await pushKeys())?.public_key ?? null;

/** Sends waiting phone alerts. Devices that have gone are forgotten. */
export async function processPushQueue({ budgetMs = 15_000 } = {}) {
  const counts = { sent: 0, failed: 0, skipped: 0 };
  const keys = await pushKeys();
  if (!keys) return counts;
  const db = createAdminClient();
  const appUrl = publicEnv.appUrl();
  const vapidDetails = { subject: appUrl.startsWith("https:") ? appUrl : "mailto:dev@localhost.invalid", publicKey: keys.public_key, privateKey: keys.private_key };
  const until = Date.now() + budgetMs;

  while (Date.now() < until) {
    const { data, error } = await db.rpc("tt_claim_push_batch", { p_limit: 20 });
    if (error) throw new Error(`push claim: ${error.message}`);
    const rows = (data ?? []) as Claimed[];
    if (!rows.length) break;
    await Promise.all(rows.map(async (r) => {
      const payload = JSON.stringify({ title: r.title, body: r.body.slice(0, 300), link: r.link ?? "/go", tag: r.delivery_id });
      const results = await Promise.all(r.devices.map(async (d): Promise<"sent" | "gone" | string> => {
        if (!PUSH_HOST.test(new URL(d.endpoint).hostname)) return "gone";
        try {
          await sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { vapidDetails, TTL: 3600, urgency: "high", timeout: 8000 });
          return "sent";
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code !== 404 && code !== 410) return code ? `push service said ${code}` : "push service didn't answer";
          await db.from("push_subscriptions").delete().eq("endpoint", d.endpoint);
          return "gone";
        }
      }));
      // One device reached is enough: trying again would repeat it there.
      const status = results.includes("sent") ? "sent" : results.every((x) => x === "gone") ? "skipped" : "failed";
      counts[status]++;
      const { error: fe } = await db.rpc("tt_finish_delivery", {
        p_id: r.delivery_id, p_status: status, p_provider: "webpush", p_message_id: null,
        p_error: status === "failed" ? results.find((x) => x !== "gone") : status === "skipped" ? "no device left" : null,
      });
      if (fe) console.error("[push] finish", fe.message);
    }));
  }
  return counts;
}

let registered = false;
/**
 * Tells the database where the live site is, so its timer can wake us when an
 * alert is waiting (tt_wake_alerts). A preview or a laptop never registers.
 */
async function registerWorker() {
  if (registered || process.env.VERCEL_ENV !== "production") return;
  const own = publicEnv.appUrl(), host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const url = own.startsWith("https://") ? own : host ? `https://${host}` : null;
  if (!url) return;
  const limit = Number(process.env.EMAIL_DAILY_LIMIT || 80);
  const { error } = await createAdminClient().from("alert_worker")
    .update({ url, email_on: emailConfigured(), email_daily_limit: Number.isInteger(limit) && limit >= 0 ? limit : 80, updated_at: new Date().toISOString() }).eq("id", true);
  if (!error) registered = true;
  else if (!notInstalled(error)) console.error("[alerts] register", error.message);
}

/** Whether a call comes from our own database. */
export async function isOurDatabase(authorization: string | null): Promise<boolean> {
  if (!authorization || !hasServiceRole()) return false;
  const { data } = await createAdminClient().from("alert_worker").select("token").maybeSingle();
  if (!data) return false;
  const got = Buffer.from(authorization), want = Buffer.from(`Bearer ${data.token}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

async function deliver() {
  if (!hasServiceRole()) return;
  await registerWorker();
  const jobs: Promise<unknown>[] = [processPushQueue(), processThanks(), ...(emailConfigured() ? [processEmailQueue({ limit: 20, budgetMs: 15_000 })] : [])];
  for (const r of await Promise.allSettled(jobs)) if (r.status === "rejected") console.error("[alerts]", r.reason instanceof Error ? r.reason.message : r.reason);
}

let last = 0;
/**
 * Sends new alerts once the response has gone out, so nobody waits for it.
 * `atMostEvery` limits callers that run on a timer.
 */
export function deliverAlertsSoon(atMostEvery = 0) {
  if (atMostEvery && Date.now() - last < atMostEvery) return;
  last = Date.now();
  after(deliver);
}
