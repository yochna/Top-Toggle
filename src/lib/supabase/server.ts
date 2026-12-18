import { createClient } from "@supabase/supabase-js";
import { Database } from "@/types/database";

/**
 * Server-only Supabase client for Server Actions and backend workflows.
 *
 * Safety rules:
 * 1. Never import/use this in client components.
 * 2. Keep secrets in environment variables only (.env.local / hosting dashboard).
 */
export function getAdminSupabaseClient() {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();

  // Service-role key only. There is deliberately NO fallback to the anon key:
  // the anon/authenticated roles have no table access (see the
  // 20261219000000_security_hardening migration), so a fallback would only turn
  // a clear configuration error into confusing permission failures.
  const serviceRoleKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ""
  ).trim();

  if (
    !supabaseUrl ||
    !serviceRoleKey ||
    supabaseUrl.includes("your-project") ||
    supabaseUrl.includes("placeholder") ||
    serviceRoleKey.includes("your-service-role-key") ||
    serviceRoleKey.includes("placeholder")
  ) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local (fresh project)."
    );
  }

  return createClient<Database>(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
