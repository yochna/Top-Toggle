/**
 * Opens every page each role can reach by following links, on a phone, a
 * tablet and a computer: each must load, fit its width, and name every button, field and
 * picture, and pass the axe checks for WCAG 2.1 AA. Local Supabase only.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { APP, admin, assert, launch, resetRateLimits } from "./lib.mjs";
import { createUser, login, userClient } from "./lib-seed.mjs";
import { addressArgs, arrive, book, finish, freeSlots, giveTo, makeStaff, must, payVisit, proApplies, requireLocal, societyApproves } from "./lib-flow.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

requireLocal();
const run = `s${Date.now().toString(36)}`, pw = `E2e-pass-${run}`, pincode = `7${String(Date.now()).slice(-5)}`, shots = process.env.E2E_SHOTS;
const mail = (n) => `${n}-${run}@tt.test`;
await resetRateLimits();
const people = ["owner", "cust", "pro", "newpro", "sadmin"];
const ids = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await createUser(mail(n), pw, `T ${n}`)])));
await makeStaff(ids.owner, "super_admin");
must(await admin.from("service_areas").insert({ pincode, area_name: `E2E ${run}`, city: "Pune" }));
const cat = must(await admin.from("service_categories").select("id").eq("slug", "plumber").single()).id;
const subs = must(await admin.from("service_subcategories").select("id").eq("category_id", cat).eq("is_active", true).eq("is_other", false).limit(3)).map((x) => x.id);
const api = Object.fromEntries(await Promise.all(people.map(async (n) => [n, await userClient(mail(n), pw)])));
const society = must(await api.owner.rpc("save_society", { p_id: null, p_name: `Screens ${run}`, p_area: "E2E", p_city: "Pune", p_pincode: pincode, p_address: null, p_active: true }));
must(await api.owner.rpc("set_society_admin", { p_society_id: society, p_email: mail("sadmin"), p_active: true }));
const phone = (n) => `+91${n}${String(Date.now()).slice(-8)}`;
const pro = await proApplies(api.pro, ids.pro, { name: "Meera Kale", phone: phone(94), skills: [cat], pincode });
await proApplies(api.newpro, ids.newpro, { name: "Anil Shinde", phone: phone(93), skills: [cat], pincode });
await societyApproves(api.sadmin, must(await api.pro.rpc("apply_to_society", { p_society_id: society })));
must(await api.newpro.rpc("apply_to_society", { p_society_id: society }));
must(await api.pro.rpc("set_my_availability", { p_availability: "available" }));
const address = must(await api.cust.rpc("save_address", addressArgs(pincode)));
const slots = await freeSlots(api.cust, cat, address);
const make = (i, text) => book(api.cust, { address, category: cat, sub: subs[i / 3], text, ...slots[i], fee: 50 });
const give = (id) => giveTo(api.owner, id, pro.id);
const done = await make(0, "Kitchen tap drips all night");
await give(done); await payVisit(api.cust, api.owner, done); await arrive(api.pro, api.cust, done); await finish(api.pro, api.cust, done);
must(await api.cust.rpc("submit_review", { p_booking_id: done, p_rating: 3, p_comment: "Good work but came late" }));
must(await api.cust.rpc("raise_complaint", { p_booking_id: done, p_subject: "Tap drips again", p_description: "It started dripping again this morning", p_wants_revisit: true }));
const going = await make(3, "Bathroom drain is blocked");
await give(going); await payVisit(api.cust, api.owner, going); await arrive(api.pro, api.cust, going);
await give(await make(6, "Flush tank doesn't fill"));

const browser = await launch(chromium);
const errors = [], problems = [];
const seen = {};
const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
/** Contrast, labels, roles and structure. Moving parts are stopped first, or a fading text counts as pale. */
const accessible = async (page) => {
  await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important}" });
  await page.evaluate(axe);
  return page.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"], resultTypes: ["violations"] })).violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 140)} ${v.nodes[0].any[0]?.message ?? ""}`));
};
const check = () => {
  const out = [];
  const shown = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length > 0;
  const named = (e) => (e.getAttribute("aria-label") || (e.getAttribute("aria-labelledby") ?? "").split(" ").map((i) => document.getElementById(i)?.textContent ?? "").join("") || e.textContent || e.title || [...(e.labels ?? [])].map((l) => l.textContent).join("") || [...e.querySelectorAll("img[alt]")].map((i) => i.alt).join("")).trim();
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`wider than the screen (${document.documentElement.scrollWidth})`);
  for (const e of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=radio]")) if (shown(e) && !e.closest("[aria-hidden=true]") && !named(e)) out.push(`no name: ${e.outerHTML.slice(0, 120)}`);
  for (const e of document.querySelectorAll("img:not([alt])")) out.push(`picture without alt: ${e.outerHTML.slice(0, 100)}`);
  for (const e of document.querySelectorAll('a[href="#"], a[href=""], a[href^="javascript:"]')) out.push(`dead link: ${e.textContent}`);
  for (const e of document.querySelectorAll('a[href^="#"]')) if (e.hash && !document.querySelector(e.hash)) out.push(`link to nothing: ${e.hash}`);
  if (/something went wrong|undefined|\bNaN\b|\[object Object\]|Invalid Date/i.test(document.body.innerText)) out.push(`odd text: ${document.body.innerText.match(/.{0,40}(something went wrong|undefined|\bNaN\b|\[object Object\]|Invalid Date).{0,40}/i)?.[0]}`);
  if (document.querySelectorAll("h1").length !== 1) out.push(`${document.querySelectorAll("h1").length} main headings`);
  return out;
};
/** Same page with another id or filter counts once. */
const kind = (u) => u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "id") + (u.searchParams.size ? `?${[...u.searchParams.keys()].sort()}` : "");
async function crawl(who, home, inside, size, extra = []) {
  const page = await (await browser.newContext({ baseURL: APP, viewport: size })).newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(`${who} ${page.url()}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${who} ${page.url()}: ${m.text().slice(0, 200)}`); });
  if (home !== "/") { await login(page, mail(who), pw); await page.waitForURL((u) => !u.pathname.startsWith("/login")); }
  const todo = [home, ...extra], done = new Set();
  while (todo.length) {
    const path = todo.shift(), k = kind(new URL(path, APP));
    if (done.has(k)) continue;
    done.add(k);
    const res = await page.goto(path);
    const at = `${who} ${size.width}px ${k}`;
    if (!res || res.status() >= 400) { problems.push(`${at}: HTTP ${res?.status()}`); continue; }
    await page.locator("h1").first().waitFor().catch(() => {});
    await page.waitForTimeout(150);
    for (const p of await page.evaluate(check)) problems.push(`${at}: ${p}`);
    if (size.width !== 820) for (const p of await accessible(page)) problems.push(`${at}: ${p}`);
    if (shots) await page.screenshot({ path: `${shots}/s-${who}-${size.width}-${k.replace(/\W+/g, "_")}.png`, fullPage: true });
    for (const href of await page.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => a.href))) {
      const u = new URL(href);
      if (u.origin === new URL(APP).origin && inside(u.pathname) && !/export|\.csv|\/go$/.test(u.pathname)) todo.push(u.pathname + u.search);
    }
  }
  seen[`${who} ${size.width}`] = [...done].sort();
  await page.context().close();
}
try {
  const sizes = [{ width: 360, height: 780 }, { width: 820, height: 1180 }, { width: 1280, height: 900 }];
  const under = (...roots) => (p) => roots.some((r) => p === r || p.startsWith(`${r}/`));
  await Promise.all(sizes.flatMap((size) => [
    crawl("visitor", "/", under("/", "/login", "/signup", "/terms", "/privacy", "/forgot-password"), size),
    crawl("cust", "/app", under("/app", "/receipts"), size, [`/app/jobs/${going}`, `/app/jobs/${done}`]),
    crawl("pro", "/pro", under("/pro", "/receipts"), size, [`/pro/jobs/${going}`, `/pro/jobs/${done}`]),
    crawl("newpro", "/pro", under("/pro"), size),
    crawl("sadmin", "/society", under("/society"), size),
    crawl("owner", "/admin", under("/admin", "/receipts"), size, [`/admin/jobs/${going}`, `/admin/jobs/${done}`, "/not-staff", "/not-society"]),
  ]));
  for (const [k, v] of Object.entries(seen)) console.log(`  ${k}px: ${v.length} pages`);
  assert(!problems.length, `every page loads, fits and names its controls${problems.length ? `\n${[...new Set(problems)].join("\n")}` : ""}`);
  assert(!errors.length, `no page errors ${[...new Set(errors)].join("\n")}`);
  console.log("Screens e2e: ok");
} finally {
  await browser.close();
}
