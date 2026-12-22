#!/usr/bin/env node
/**
 * Concurrency tests: many real connections doing the same thing at once.
 * Run after `npm run test:db`; it reuses the migrated throwaway database.
 */
import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const db = process.env.TT_TEST_DB || "tt_test";
const N = 12;
const args = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", db, "-c"];
const sql = (q) => execFileSync("psql", [...args, q], { encoding: "utf8" }).trim();
const attempt = (q) => new Promise((res) => execFile("psql", [...args, q], (err, out, stderr) => res({ ok: !err, out: out.trim(), err: stderr })));
// pg_sleep lines the connections up so they really collide.
const at = String(Date.now() / 1000 + 1.2);
const wait = (offset) => `SELECT pg_sleep(greatest(0, ${at} + ${offset} - extract(epoch FROM clock_timestamp())));`;
const as = (uid) => `SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`;
const last = (s) => s.split("\n").pop();
let failed = 0;
const check = (ok, what) => { console.log(`  ${ok ? "ok" : "FAILED"}: ${what}`); if (!ok) failed++; };

const cus = randomUUID();
const pros = Array.from({ length: N }, () => randomUUID());
const pin = "411014";
sql(`UPDATE app_settings SET max_bookings_per_slot = 5;
  INSERT INTO service_areas(pincode, area_name, city) VALUES ('${pin}', 'Race', 'Pune') ON CONFLICT DO NOTHING;
  INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x, x || '@race.test', now() FROM unnest(ARRAY['${[cus, ...pros].join("','")}']::uuid[]) x;`);
const cat = sql(`SELECT id FROM service_categories WHERE slug = 'pest-control'`);
sql(pros.map((p, i) => `INSERT INTO pros(user_id, full_name, phone, base_pincode, status, approved_by, availability) VALUES ('${p}', 'Racer ${i}', '+9197000000${10 + i}', '${pin}', 'approved', '${cus}', 'available');
  INSERT INTO pro_skills(pro_id, category_id) SELECT id, '${cat}' FROM pros WHERE user_id = '${p}';`).join("\n"));
const addr = last(sql(`${as(cus)} SELECT save_address(NULL, 'Home', 'Racer', '+919700000001', '1 Race Rd', NULL, NULL, 'Race', 'Pune', 'MH', '${pin}', NULL, NULL, 'none')`));
const book = (day, slot, key, text) => `SELECT create_booking('${addr}', '${cat}', NULL, '${text}', 'normal', (now() AT TIME ZONE 'Asia/Kolkata')::date + ${day}, '${slot}', ${key ? `'${key}'` : "NULL"}, 50)->>'id'`;

const job = last(sql(`${as(cus)} ${book(6, "10:00", null, "Ants in the kitchen")}`));
const key = randomUUID();

const [claims, sameKey, sameJob, slot] = await Promise.all([
  Promise.all(pros.map((p) => attempt(`${as(p)} ${wait(0)} SELECT claim_booking('${job}')`))),
  Promise.all(pros.map(() => attempt(`${as(cus)} ${wait(0)} ${book(7, "10:00", key, "Termites in the door")}`))),
  Promise.all(pros.map(() => attempt(`${as(cus)} ${wait(0)} ${book(8, "10:00", null, "Rats in the garden")}`))),
  Promise.all(pros.map((_, i) => attempt(`${as(cus)} ${wait(0)} ${book(9, "10:00", null, `Different pest number ${i}`)}`))),
]);
check(claims.filter((c) => c.ok).length === 1, `one of ${N} Pros claims the job (${claims.filter((c) => c.ok).length})`);
check(claims.filter((c) => !c.ok).every((c) => !/deadlock/.test(c.err)), "no deadlock while claiming");
check(new Set(sameKey.map((r) => last(r.out))).size === 1 && sameKey.every((r) => r.ok), "same submission sent many times makes one booking");
check(sameJob.filter((r) => r.ok).length === 1, "identical bookings at once: one accepted");
check(slot.filter((r) => r.ok).length === 5, `slot limit of 5 holds (${slot.filter((r) => r.ok).length})`);

// Arrival twice at once, then checkout callback and webhooks together.
const pro = sql(`SELECT p.user_id FROM bookings b JOIN pros p ON p.id = b.pro_id WHERE b.id = '${job}'`);
const arrivals = await Promise.all(Array.from({ length: 6 }, () => attempt(`${as(pro)} SELECT mark_arrived('${job}')`)));
check(arrivals.filter((r) => r.ok).length === 1 && sql(`SELECT count(*) FROM visit_fees WHERE booking_id = '${job}'`) === "1", "arrival raises one visit charge");
sql(`UPDATE bookings SET pricing_type = 'fixed', base_amount = 300 WHERE id = '${job}'`);
sql(`${as(cus)} SELECT confirm_visit('${job}')`);
const atDoor = await Promise.all(Array.from({ length: 6 }, () => attempt(`${as(pro)} SELECT record_payment('${job}', 50, 'cash')`)));
check(atDoor.filter((r) => r.ok).length === 1, "visit charge is recorded once");
sql("UPDATE app_settings SET business_upi_id = 'race@okbank'; UPDATE visit_fees SET confirmed_at = now() WHERE status = 'confirmed'");
const dues = await Promise.all(Array.from({ length: 6 }, (_, i) => attempt(`${as(pro)} SELECT pay_platform_due('70000000000${i}')`)));
check(dues.filter((r) => r.ok).length === 1, "a due is paid once");
sql(`${as(pro)} SELECT transition_booking('${job}', 'in_progress'); SELECT transition_booking('${job}', 'work_completed');`);
const orders = await Promise.all(Array.from({ length: 6 }, () => attempt(`SET ROLE service_role; SELECT tt_gateway_prepare_order('${cus}', '${job}', 'test')`)));
check(orders.filter((r) => r.ok).length === 1, "one gateway order is opened");
const o = JSON.parse(orders.find((r) => r.ok).out);
sql(`SELECT tt_gateway_attach_order('${o.id}', 'order_race_${job.slice(0, 8)}')`);
const pays = await Promise.all(Array.from({ length: N }, () => attempt(`SET ROLE service_role; SELECT tt_gateway_capture('order_race_${job.slice(0, 8)}', 'pay_race_${job.slice(0, 8)}', ${o.amount_paise}, 'INR', 'upi', 'test', 'webhook')`)));
check(pays.every((r) => r.ok) && sql(`SELECT count(*) || '/' || sum(t.amount) FROM payment_transactions t JOIN payments p ON p.id = t.payment_id WHERE p.booking_id = '${job}'`) === `2/${(50 + o.amount_paise / 100).toFixed(2)}`, "repeated payment callbacks record one payment");

// Two different jobs, one Pro at their limit; assign against claim; cancel against claim; sweeper against claims.
const [p1, p2] = pros;
const idOf = (u) => sql(`SELECT id FROM pros WHERE user_id = '${u}'`);
sql(`UPDATE app_settings SET max_active_jobs_per_pro = 1, business_upi_id = NULL;`);
const adm = "10000000-0000-0000-0000-000000000001";
const mk = (day, t) => last(sql(`${as(cus)} ${book(day, t, null, `Race job ${day} ${t}`)}`));
const [j1, j2, j3, j4] = [mk(10, "08:00"), mk(10, "12:00"), mk(11, "08:00"), mk(11, "12:00")];
const both = await Promise.all([j1, j2, j1, j2].map((j) => attempt(`${as(p1)} SELECT claim_booking('${j}')`)));
check(sql(`SELECT count(*) FROM bookings WHERE pro_id = '${idOf(p1)}' AND status = 'assigned'`) === "1", `a Pro can't pass their job limit by claiming twice at once (${both.filter((r) => r.ok).length} ok)`);
sql("UPDATE app_settings SET max_active_jobs_per_pro = 10");
const mixed = await Promise.all([...pros.slice(2, 8).map((p) => attempt(`${as(p)} SELECT claim_booking('${j3}')`)), attempt(`${as(adm)} SELECT assign_booking('${j3}', '${idOf(p2)}', 'Race')`), attempt("SET ROLE service_role; SELECT tt_sweep_jobs()")]);
check(sql(`SELECT count(*) FROM bookings WHERE id = '${j3}' AND status = 'assigned' AND pro_id IS NOT NULL`) === "1" && mixed.every((r) => !/deadlock/.test(r.err)), "claims, staff assignment and the sweeper leave one owner");
const cancelled = await Promise.all([attempt(`${as(cus)} SELECT transition_booking('${j4}', 'cancelled', 'Changed my mind')`), ...pros.slice(2, 8).map((p) => attempt(`${as(p)} SELECT claim_booking('${j4}')`))]);
const end = sql(`SELECT status || '/' || (pro_id IS NOT NULL) FROM bookings WHERE id = '${j4}'`);
check(["cancelled/false", "cancelled/true", "assigned/true"].includes(end) && (!cancelled[0].ok || end.startsWith("cancelled")), `cancel against claim ends in one state (${end})`);

// Refunds: the paid amount can't go out twice.
const refunds = await Promise.all(Array.from({ length: 6 }, () => attempt(`${as(adm)} SELECT record_refund('${job}', 50, 'Race refund')`)));
check(Number(sql(`SELECT amount_refunded FROM payments WHERE booking_id = '${job}'`)) <= 50 && refunds.every((r) => !/deadlock/.test(r.err)), `cash refund is bounded (${refunds.filter((r) => r.ok).length} ok)`);

// Two people double-tapping "Raise complaint", and two email workers.
const complaints = await Promise.all(Array.from({ length: 6 }, () => attempt(`${as(cus)} SELECT raise_complaint('${job}', 'Pests are back', 'They came back overnight')`)));
check(complaints.filter((r) => r.ok).length === 1, "one complaint from many taps");
sql(`SELECT tt_notify('${cus}', 'race.mail', 'Mail ' || i, 'x', '/', 'x', NULL, 'race' || i) FROM generate_series(1, 20) i`);
const mail = await Promise.all(Array.from({ length: 6 }, () => attempt("SET ROLE service_role; SELECT delivery_id FROM tt_claim_email_batch(50)")));
const ids = mail.flatMap((r) => r.out.split("\n").filter(Boolean));
check(ids.length > 0 && new Set(ids).size === ids.length, `parallel email workers never take the same email (${ids.length})`);
if (failed) process.exit(1);
