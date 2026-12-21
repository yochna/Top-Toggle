import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";

/**
 * Anonymous, cookie-free client for public catalogue data. Keeping this out of
 * the cookie-bound client lets the landing page use the shared data cache
 * instead of hitting Supabase on every click.
 */
export function createPublicClient() {
  return createSupabaseClient(publicEnv.supabaseUrl(), publicEnv.supabaseAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
