import { headers } from "next/headers";
import { getAdminSupabaseClient } from "@/lib/supabase/server";

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
};

type Bucket = { count: number; resetAt: number };

// Fallback only: used if the database limiter is unreachable. On serverless this
// is per-instance, so it is a safety net, not the primary control.
const buckets = new Map<string, Bucket>();

function memoryRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfterSec: Math.ceil(windowMs / 1000) };
  }
  if (existing.count >= limit) {
    return { ok: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  existing.count += 1;
  return {
    ok: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
}

/**
 * Atomic, shared rate limit backed by Postgres (public.rate_limit_hit).
 * Falls back to an in-memory bucket if the database call fails.
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  try {
    const supabase = getAdminSupabaseClient();
    const { data, error } = await (supabase as any).rpc("rate_limit_hit", {
      p_key: key,
      p_limit: limit,
      p_window_ms: windowMs,
    });
    if (!error && data) {
      const row = Array.isArray(data) ? data[0] : data;
      if (row && typeof row.ok === "boolean") {
        return {
          ok: row.ok,
          remaining: Number(row.remaining ?? 0),
          retryAfterSec: Number(row.retry_after_sec ?? 1),
        };
      }
    }
    if (error) console.warn("rateLimit: database limiter unavailable, using in-memory fallback:", error.message);
  } catch (e: any) {
    console.warn("rateLimit: database limiter unavailable, using in-memory fallback:", e?.message);
  }
  return memoryRateLimit(key, limit, windowMs);
}

export function getClientKey(prefix: string, ...parts: Array<string | undefined | null>) {
  const safe = parts
    .map((p) => (p || "").trim().toLowerCase().slice(0, 80))
    .filter(Boolean)
    .join("|");
  return `${prefix}:${safe || "anonymous"}`;
}

/** Best-effort client IP. On Vercel x-forwarded-for is set by the platform. */
export function getClientIp(): string {
  try {
    const h = headers();
    return (
      h.get("x-real-ip")?.trim() ||
      h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "unknown"
    );
  } catch {
    return "unknown";
  }
}
