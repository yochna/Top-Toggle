/** Seconds since the person last proved who they are, from the session token's `amr` list. */
export function secondsSinceSignIn(accessToken: string, now = Date.now()): number {
  try {
    const part = accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const amr = (JSON.parse(atob(part)) as { amr?: { timestamp?: number }[] }).amr ?? [];
    const last = Math.max(...amr.map((a) => Number(a.timestamp) || 0));
    return last > 0 ? Math.max(0, now / 1000 - last) : Infinity;
  } catch {
    return Infinity;
  }
}

/** A new password needs a sign-in or reset link this recent, not just an open session. */
export const PASSWORD_CHANGE_WINDOW = 30 * 60;
