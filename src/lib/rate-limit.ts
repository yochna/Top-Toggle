import "server-only";
import { headers } from "next/headers";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";

type Bucket = { count: number; resetAt: number };
const memory = new Map<string, Bucket>();

function memoryHit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const b = memory.get(key);
  if (!b || b.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  b.count += 1;
  return b.count <= limit;
}

/**
 * Shared, atomic rate limit backed by public.rate_limit_hit (Postgres).
 * Falls back to a per-instance in-memory bucket if the service key is absent
 * or the database call fails.
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  if (hasServiceRole()) {
    try {
      const { data, error } = await createAdminClient().rpc("rate_limit_hit", {
        p_key: key,
        p_limit: limit,
        p_window_ms: windowMs,
      });
      if (!error && Array.isArray(data) && data[0]) return Boolean(data[0].ok);
    } catch {
      /* fall through */
    }
  }
  return memoryHit(key, limit, windowMs);
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip") || "unknown").trim();
}
