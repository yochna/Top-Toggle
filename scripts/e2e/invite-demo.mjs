#!/usr/bin/env node
/** A society admin adds a plumber by link, who joins, is checked and approved. Then, if the app runs with DEMO_CODE set, the demo sign-ins. Local Supabase only. */
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { APP, admin, assert, launch, resetRateLimits, until } from "./lib.mjs";
import { createUser, login as signIn, userClient } from "./lib-seed.mjs";
import { must, photoFile, requireLocal, societyApproves } from "./lib-flow.mjs";
requireLocal();
const run = Date.now().toString(36), pw = "E2e-pass-" + run, mail = (n) => `${n}-inv${run}@tt.test`, pincode = "4" + String(Date.now()).slice(-5), phone = `96${String(Date.now()).slice(-8)}`;
await resetRateLimits();
const sad = await createUser(mail("sad"), pw, "Society Admin");
must(await admin.from("service_areas").insert({ pincode, area_name: `Inv ${run}`, city: "Pune" }));
const soc = must(await admin.from("society").insert({ name: `Invite ${run}`, area: "Kothrud", city: "Pune", pincode, is_active: true }).select("id").single()).id;
must(await admin.from("society_admins").insert({ user_id: sad, society_id: soc }));
const browser = await launch(chromium);
const errors = [];
let n = 0;
const login = async (p, email) => { await signIn(p, email, pw); await p.waitForURL((u) => !u.pathname.startsWith("/login")); };
const page = async () => { const p = await (await browser.newContext({ baseURL: APP, viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10_000); p.on("pageerror", (e) => errors.push(e.message)); return p; };
const snap = async (p, name) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/inv-${++n}-${name}.png`, fullPage: true }); };
try {
  const a = await page();
  await login(a, mail("sad"));
  await a.goto("/society");
  await a.getByRole("button", { name: "Add a Pro" }).click();
  await a.fill("#invite-name", "Ramu Kale");
  await a.fill("#invite-phone", phone);
  await a.getByRole("button", { name: "Add Pro", exact: true }).click();
  await a.getByRole("alert").filter({ hasText: "Choose what work they do" }).waitFor();
  await a.getByRole("button", { name: "Plumber" }).click();
  await snap(a, "add");
  await a.getByRole("button", { name: "Add Pro", exact: true }).click();
  const wa = await a.getByRole("link", { name: /Send the link to Ramu Kale/ }).first().getAttribute("href");
  await snap(a, "send");
  const token = must(await admin.from("society_invites").select("token").eq("society_id", soc).single()).token;
  assert(wa.startsWith(`https://wa.me/91${phone}?text=`) && decodeURIComponent(wa).includes(`/pro/join?invite=${token}`), "WhatsApp opens to the Pro's number with their own link");
  await a.getByRole("button", { name: "Done" }).click();
  await snap(a, "list");

  const p = await page();
  await p.goto(`/pro/join?invite=${token}`);
  await p.getByRole("heading", { name: "Create your Pro account" }).waitFor();
  await p.fill("#fullName", "Ramu Kale"); await p.fill("#email", mail("ramu")); await p.fill("#password", pw);
  await p.getByRole("button", { name: "Create account" }).click();
  await p.getByText(`Invite ${run} added you.`).waitFor();
  assert((await p.inputValue("#pro-phone")).endsWith(phone) && (await p.inputValue("#pro-pin")) === pincode && (await p.getByRole("button", { name: "Plumber" }).getAttribute("aria-pressed")) === "true", "the form opens filled in");
  await snap(p, "join");
  await p.fill("#pro-upi", "ramu@example");
  await p.locator("form button[type=submit]").click();
  await p.locator("#doc-kind").waitFor();
  const send = p.getByRole("button", { name: `Send to Invite ${run}` });
  assert(await send.isDisabled(), "nothing goes to the society without a photo ID");
  await p.setInputFiles("#doc-file", photoFile("id.png"));
  await until(async () => send.isEnabled());
  await snap(p, "id");
  await send.click();
  await p.waitForURL("**/pro/society");
  const m = must(await admin.from("society_pros").select("id, status, added_by_admin, pro_id").eq("society_id", soc).single());
  assert(m.status === "pending" && m.added_by_admin, "it reaches the society as waiting, not approved");
  assert(!must(await admin.rpc("tt_pro_cleared", { p_pro_id: m.pro_id, p_society_id: soc })), "and they can't get a job yet");

  const other = await page();
  await createUser(mail("other"), pw, "Other");
  await login(other, mail("other"));
  await other.goto(`/pro/join?invite=${token}`);
  await other.getByText("This invitation link has been used or has ended").waitFor();
  assert(true, "the used link does nothing for anyone else");

  await a.goto(`/society/pros/${m.id}`);
  assert(await a.getByRole("button", { name: "Approve this Pro" }).isDisabled(), "the admin still has to complete the checks");
  await societyApproves(await userClient(mail("sad"), pw), m.id);
  assert(must(await admin.rpc("tt_pro_cleared", { p_pro_id: m.pro_id, p_society_id: soc })), "after every check and the approval, they can");

  const d = await page();
  const buttons = d.getByRole("heading", { name: "Open the demo as" });
  await d.goto("/demo");
  await d.getByText("This demo link isn't complete").waitFor();
  assert(await buttons.count() === 0, "a stranger sees no demo buttons");
  await d.goto("/demo?code=wrong-code-wrong-code");
  assert(await buttons.count() === 0, "nor with a wrong code");
  if (process.env.DEMO_CODE) {
    await d.goto(`/demo?code=${process.env.DEMO_CODE}`);
    await buttons.waitFor();
    assert(await d.locator("input").count() === 0, "the demo page asks for nothing");
    assert(!d.url().includes("code="), "the code doesn't stay in the address bar");
    await snap(d, "demo");
    const taken = (await admin.from("profiles").select("id").eq("email", "admin@demo.tapandtoggle.example")).data;
    if (!taken.length) {
      const squatter = await createUser("admin@demo.tapandtoggle.example", pw, "Squatter");
      await d.getByRole("button", { name: /^Admin/ }).click();
      await d.getByText("The demo couldn't open").waitFor({ timeout: 60_000 });
      assert(!must(await admin.from("staff_members").select("user_id").eq("user_id", squatter)).length, "a stranger who took the demo admin's email first is not made an admin");
      must(await admin.auth.admin.deleteUser(squatter));
    }
    for (const [name, path] of [["Customer", "/app/book"], ["Pro", "/pro"], ["Society admin", "/society"], ["Admin", "/admin"]]) {
      await d.goto("/demo");
      await d.getByRole("button", { name: new RegExp(`^${name}`) }).click();
      await d.waitForURL((u) => u.pathname === path, { timeout: 60_000 });
      await snap(d, `demo-${name.replace(" ", "-")}`);
      assert(true, `demo opens as ${name}, and the link switches person`);
    }
  } else console.log("  - DEMO_CODE is not set, so the demo sign-ins were skipped");
  assert(errors.length === 0, `no page errors ${errors.join("; ")}`);
  console.log("Invite e2e: ok");
} finally { await browser.close(); }
