#!/usr/bin/env node
/** A society admin adds a plumber by link, who joins, is checked and approved. Then, if the app runs with DEMO_CODE set, the demo sign-ins. Local Supabase only. */
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { APP, admin, assert, launch, resetRateLimits, until } from "./lib.mjs";
import { createUser, login as signIn, userClient } from "./lib-seed.mjs";
import { must, photoFile, requireLocal } from "./lib-flow.mjs";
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
  await a.getByRole("link", { name: "Add a Pro" }).click();
  const add = a.getByRole("button", { name: "Add this Pro" });
  await a.fill("#add-name", "Ramu Kale");
  await a.fill("#add-phone", phone);
  await add.click();
  for (const t of ["Choose what work they do", "Add their photo ID", "Ask them first, then tick this"]) await a.getByRole("alert").filter({ hasText: t }).waitFor();
  const keys = must(await admin.from("verification_items").select("key").eq("is_active", true).eq("is_required", true)).map((c) => c.key);
  assert(await a.getByRole("alert").filter({ hasText: "Say what you checked" }).count() === keys.length, "every check has to be filled in");
  await snap(a, "missing");
  await a.getByRole("button", { name: "Plumber" }).click();
  await a.fill("#add-area", "Karve Nagar"); await a.fill("#add-pincode", pincode); await a.fill("#add-experienceYears", "8");
  await a.setInputFiles("#file-id_proof", photoFile("ramu-id.png"));
  for (const k of keys) await a.fill(`#check-${k}`, "Checked in person");
  await a.getByRole("checkbox").check();
  assert(await a.locator("form").getByRole("alert").count() === 0, "each message goes once it is fixed");
  await snap(a, "add");
  await add.click();
  const wa = await a.getByRole("link", { name: /Send the link to Ramu Kale/ }).first().getAttribute("href");
  await snap(a, "send");
  const token = must(await admin.from("society_invites").select("token").eq("society_id", soc).single()).token;
  assert(wa.startsWith(`https://wa.me/91${phone}?text=`) && decodeURIComponent(wa).includes(`/pro/join?invite=${token}`), "WhatsApp opens to the Pro's number with their own link");
  await a.getByRole("link", { name: "Done" }).click();
  await snap(a, "list");

  const p = await page();
  await p.goto(`/pro/join?invite=${token}`);
  await p.getByRole("heading", { name: "Create your Pro account" }).waitFor();
  await p.fill("#fullName", "Ramu Kale"); await p.fill("#email", mail("ramu")); await p.fill("#password", pw);
  await p.getByRole("button", { name: "Create account" }).click();
  await p.getByText(`Invite ${run} added you.`).waitFor();
  assert((await p.inputValue("#pro-phone")).endsWith(phone) && (await p.inputValue("#pro-pin")) === pincode && (await p.getByRole("button", { name: "Plumber" }).getAttribute("aria-pressed")) === "true" && (await p.inputValue("#pro-exp")) === "8" && (await p.inputValue("#pro-area")) === "Karve Nagar", "the form opens filled in");
  await snap(p, "join");
  await p.fill("#pro-upi", "ramu@example");
  await p.locator("form button[type=submit]").click();
  await p.getByText("there is nothing to upload").waitFor();
  const send = p.getByRole("button", { name: `Send to Invite ${run}` });
  assert(await send.isEnabled(), "the Pro uploads nothing: the society's photo ID is used");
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
  await a.getByText("make sure this account is theirs").waitFor();
  await snap(a, "ready");
  const { path } = must(await admin.from("pro_documents").select("path:storage_path").eq("pro_id", m.pro_id).single());
  const sees = async (who) => !!(await (await userClient(mail(who), pw)).storage.from("pro-documents").createSignedUrl(path, 60)).data?.signedUrl;
  assert(await sees("sad") && !(await sees("other")), "the admin can open the photo ID, a stranger can't");
  await a.getByRole("button", { name: "Approve this Pro" }).click();
  await until(async () => must(await admin.from("society_pros").select("status").eq("id", m.id).single()).status === "approved");
  assert(must(await admin.rpc("tt_pro_cleared", { p_pro_id: m.pro_id, p_society_id: soc })), "after the admin's one tap, they can");

  // A link that is removed takes the photo ID with it.
  const sadApi = await userClient(mail("sad"), pw), gone = `${soc}/${crypto.randomUUID()}.png`;
  must(await sadApi.storage.from("pro-documents").upload(gone, Buffer.from("x"), { contentType: "image/png" }));
  assert((await (await userClient(mail("other"), pw)).storage.from("pro-documents").upload(`${soc}/${crypto.randomUUID()}.png`, Buffer.from("x"), { contentType: "image/png" })).error, "a stranger can't add files to a society");
  const cat = must(await admin.from("service_categories").select("id").eq("slug", "plumber").single()).id;
  must(await sadApi.rpc("society_add_verified_pro", { p_society_id: soc, p_name: "Not Coming", p_phone: `+9195${String(Date.now()).slice(-8)}`, p_email: null, p_skills: [cat], p_experience_years: 1, p_area: "Here", p_pincode: pincode, p_documents: [{ kind: "id_proof", path: gone }], p_checks: Object.fromEntries(keys.map((k) => [k, "Checked"])), p_agreed: true }));
  must(await sadApi.rpc("society_cancel_invite", { p_invite_id: must(await admin.from("society_invites").select("id").eq("society_id", soc).eq("name", "Not Coming").single()).id }));
  await fetch(`${APP}/api/cron/notifications`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  const left = must(await admin.storage.from("pro-documents").list(soc)).map((f) => `${soc}/${f.name}`);
  assert(!left.includes(gone) && left.includes(path), "removing a link deletes its photo ID, and no one else's");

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
