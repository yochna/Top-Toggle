import "server-only";
import type { ZodError } from "zod";

export type ActionResult<T = undefined> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export function fail(error: string, fieldErrors?: Record<string, string>): ActionResult<never> {
  return { ok: false, error, fieldErrors };
}

export function fromZod(err: ZodError): ActionResult<never> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".");
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return { ok: false, error: "Please fix the highlighted fields.", fieldErrors };
}

/**
 * Turns a Postgres/PostgREST error into a message safe to show users.
 * Permission errors are reported as such — never silently swallowed.
 */
export function fromDbError(error: { code?: string; message?: string } | null | undefined, fallback = "Something went wrong."): ActionResult<never> {
  if (!error) return fail(fallback);
  switch (error.code) {
    case "42501":
      return fail("You don't have permission to do that.");
    case "23505":
      return fail("That already exists.");
    case "23503":
      return fail("This refers to something that no longer exists.");
    case "23514":
    case "23P01":
      return fail(cleanDbMessage(error.message) || "That change isn't allowed.");
    case "P0001":
      return fail(cleanDbMessage(error.message) || fallback);
    default:
      console.error("[db]", error.code, error.message);
      return fail(fallback);
  }
}

function cleanDbMessage(msg?: string) {
  if (!msg) return "";
  return msg.replace(/^ERROR:\s*/i, "").replace(/\s+/g, " ").trim();
}
