/**
 * Shared helpers for end-to-end scripts. Requires a running app
 * (APP_URL, default http://localhost:3000) and local Supabase with Mailpit.
 */
import { createClient } from "@supabase/supabase-js";

export const APP = process.env.APP_URL || "http://localhost:3000";
export const MAILPIT = process.env.MAILPIT_URL || "http://127.0.0.1:54324";

export const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`  ✓ ${msg}`);
}

/** Latest email link sent to `to` (polls Mailpit). */
export async function latestLink(to, { after = 0, timeout = 15000 } = {}) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`);
    const { messages = [] } = await res.json();
    const msg = messages.find((m) => new Date(m.Created).getTime() > after);
    if (msg) {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json();
      const html = full.HTML || full.Text;
      const m = html.match(/href="([^"]+)"/) || html.match(/(https?:\/\/\S+)/);
      if (m) return m[1].replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No email for ${to}`);
}

export async function clearMail() {
  await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });
}

/** Repeated local runs share one IP; clear limiter buckets so tests start clean. */
export async function resetRateLimits() {
  await admin.from("rate_limit_bucket").delete().neq("key", "");
}

/** Polls `fn` until it returns truthy (for server writes triggered by clicks). */
export async function until(fn, { timeout = 20000, interval = 300 } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, interval));
  }
  return last;
}

/**
 * A browser whose page loads wait until streamed content is in place. While a
 * page streams in, React briefly keeps a hidden copy of each late part, which
 * would match a locator twice.
 */
export async function launch(chromium) {
  const browser = await chromium.launch();
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async ({ firstVisit, ...options } = {}) => {
    const context = await newContext(options);
    // The tour opens by itself on a first visit, over whatever else is being tested.
    if (!firstVisit) await context.addInitScript(() => { try { localStorage.setItem("tt-tour-seen", "1"); } catch { /* blank page */ } });
    const newPage = context.newPage.bind(context);
    context.newPage = async () => {
      const page = await newPage();
      for (const name of ["goto", "reload"]) {
        const load = page[name].bind(page);
        page[name] = async (...args) => {
          const response = await load(...args);
          await page.waitForFunction(() => !document.querySelector('div[hidden][id^="S:"]'), null, { timeout: 10000 });
          return response;
        };
      }
      return page;
    };
    return context;
  };
  return browser;
}
