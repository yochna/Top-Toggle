"use client";

import { unstable_rethrow } from "next/navigation";

export const NO_CONNECTION = "We couldn't reach Tap & Toggle. Check your connection and try again.";

/**
 * Runs a server action. When the connection drops, or the site was updated while
 * the page was open, the person keeps their page and what they typed, with a
 * plain message, instead of an error screen.
 */
export async function reach<R>(fn: () => Promise<R>): Promise<R | { ok: false; error: string; fieldErrors?: undefined; offline: true }> {
  try {
    return await fn();
  } catch (e) {
    unstable_rethrow(e); // a redirect after signing in is not a failure
    console.error(e);
    return { ok: false, error: e instanceof TypeError ? NO_CONNECTION : "That didn't work. Reload the page and try again.", offline: true };
  }
}
