"use server";

import { getAdminSupabaseClient } from "@/lib/supabase/server";
import { verifyAdminSession } from "@/lib/auth/adminAuth";

export interface AdminUserRow {
  id: string;
  email: string;
  created_at?: string;
  last_sign_in_at?: string | null;
}

export async function listAdminUsersAction(): Promise<{
  success: boolean;
  users: AdminUserRow[];
  error?: string;
}> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) return { success: false, users: [], error: "Unauthorized" };

    const supabase = getAdminSupabaseClient();
    const { data, error } = await (supabase as any).auth.admin.listUsers({ page: 1, perPage: 200 });
    if (error) {
      console.error("listAdminUsersAction failed:", error);
      return { success: false, users: [], error: "Could not load admin users. Check Supabase configuration." };
    }

    const users = ((data?.users || []) as any[]).map((u) => ({
      id: u.id,
      email: u.email || "",
      created_at: u.created_at,
      last_sign_in_at: u.last_sign_in_at || null,
    }));

    return { success: true, users };
  } catch (err: any) {
    console.error("listAdminUsersAction error:", err);
    return { success: false, users: [], error: "Could not load admin users. Make sure Supabase is configured." };
  }
}

export async function createAdminUserAction(input: {
  email: string;
  password: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await verifyAdminSession();
    if (!auth.authenticated) return { success: false, error: "Unauthorized" };

    const email = (input.email || "").trim().toLowerCase();
    const password = (input.password || "").trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { success: false, error: "Enter a valid email address." };
    }
    if (password.length < 8) {
      return { success: false, error: "Password must be at least 8 characters." };
    }

    const supabase = getAdminSupabaseClient();
    const { error } = await (supabase as any).auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (error) {
      const msg = String(error.message || "").toLowerCase();
      if (msg.includes("already") || msg.includes("exists") || msg.includes("registered")) {
        return { success: false, error: "An admin with this email already exists." };
      }
      console.error("createAdminUserAction failed:", error);
      return { success: false, error: "Could not create admin user." };
    }

    return { success: true };
  } catch (err: any) {
    console.error("createAdminUserAction error:", err);
    return { success: false, error: "Could not create admin user. Make sure Supabase is configured." };
  }
}
