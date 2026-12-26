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
const book = (day, slot, key, text) => `SELECT t_book('${addr}', '${cat}', NULL, '${text}', 'normal', (now() AT TIME ZONE 'Asia/Kolkata')::date + ${day}, '${slot}', ${key ? `'${key}'` : "NULL"}, 50)->>'id'`;

const job = last(sql(`${as(cus)} ${book(6, "10:00", null, "Ants in the kitchen")}`));
const key = randomUUID();

const [claims, sameKey, sameJob, slot] = await Promise.all([
  Promise.all(pros.map((p) => attempt(`${as(p)} ${wait(0)} SELECT t_old_job('${job}')`))),
  Promise.all(pros.map(() => attempt(`${as(cus)} ${wait(0)} ${book(7, "10:00", key, "Termites in the door")}`))),
  Promise.all(pros.map(() => attempt(`${as(cus)} ${wait(0)} ${book(8, "10:00", null, "Rats in the garden")}`))),
  Promise.all(pros.map((_, i) => attempt(`${as(cus)} ${wait(0)} ${book(9, "11:00", null, `Different pest number ${i}`)}`))),
]);
const refs = sql("SELECT count(*) || '/' || count(DISTINCT reference) FROM bookings").split("/");
check(refs[0] === refs[1] && Number(refs[0]) > 6, `booking references are unique (${refs[0]})`);
check(claims.filter((c) => c.ok).length === 1, `one job has one Pro, whoever is first of ${N} (${claims.filter((c) => c.ok).length})`);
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

// The new flow. Two Pros approved by one society; everything else is refused.
const adm = "10000000-0000-0000-0000-000000000001";
const idOf = (u) => sql(`SELECT id FROM pros WHERE user_id = '${u}'`);
sql("UPDATE app_settings SET business_upi_id = NULL");
const soc = last(sql(`${as(adm)} SELECT save_society(NULL, 'Race Society', 'Race', 'Pune', '${pin}', NULL, true)`));
const [p1, p2] = [idOf(pros[0]), idOf(pros[1])];
sql([p1, p2].map((p) => `INSERT INTO pro_documents(pro_id, kind, storage_path, mime_type, size_bytes, state) VALUES ('${p}', 'id_proof', '${p}/id.jpg', 'image/jpeg', 1, 'verified');
  WITH m AS (INSERT INTO society_pros(society_id, pro_id, status, decided_at) VALUES ('${soc}', '${p}', 'approved', now()) RETURNING id)
  INSERT INTO society_pro_checks(membership_id, item_key, state) SELECT m.id, i.key, 'verified' FROM m, verification_items i;`).join("\n"));
const cust = Array.from({ length: N }, () => randomUUID());
sql(`INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x, x || '@race.test', now() FROM unnest(ARRAY['${cust.join("','")}']::uuid[]) x`);
const addrs = cust.map((c, i) => last(sql(`${as(c)} SELECT save_address(NULL, 'Home', 'Racer', '+91970000010${i % 10}', '', NULL, NULL, 'Race', 'Pune', 'MH', '${pin}', NULL, NULL, 'none', true, '${i + 1}', 'Race House')`)));
const req = (i, day, t, text) => `${as(cust[i])} SELECT t_book('${addrs[i]}', '${cat}', NULL, '${text}', 'normal', (now() AT TIME ZONE 'Asia/Kolkata')::date + ${day}, '${t}', NULL, 50, '${soc}')->>'id'`;
const seats = await Promise.all(cust.map((_, i) => attempt(req(i, 10, "10:00", "Ants near the sink"))));
check(seats.filter((x) => x.ok).length === 2 && seats.every((x) => x.ok || /fully booked/.test(x.err)), `two free Pros, two bookings out of ${N} at once (${seats.filter((x) => x.ok).length})`);
// Starts an hour apart but too close to travel: still one Pro each.
const near = await Promise.all(cust.map((_, i) => attempt(req(i, 11, i % 2 ? "10:00" : "11:00", "Ants near the door"))));
check(near.filter((x) => x.ok).length === 2, `neighbouring slots share the same Pros (${near.filter((x) => x.ok).length})`);
const [w1, w2] = seats.filter((x) => x.ok).map((x) => last(x.out));
const given = await Promise.all([w1, w2, w1, w2].map((j) => attempt(`${as(adm)} SELECT t_give('${j}', '${p1}')`)));
check(sql(`SELECT count(*) FROM bookings WHERE pro_id = '${p1}' AND status = 'assigned'`) === "1" && given.every((x) => !/deadlock/.test(x.err)), "one Pro is never given two visits at one time");
const mine = sql(`SELECT id FROM bookings WHERE pro_id = '${p1}' AND status = 'assigned'`), owner = sql(`SELECT customer_id FROM bookings WHERE id = '${mine}'`);
const sent = await Promise.all(Array.from({ length: 6 }, (_, i) => attempt(`${as(owner)} SELECT submit_visit_payment('${mine}', '90000000000${i}')`)));
check(sent.filter((x) => x.ok).length === 1, "one payment claim from many taps");
const vp = sql(`SELECT id FROM visit_payments WHERE booking_id = '${mine}'`);
const verified = await Promise.all([...Array.from({ length: 5 }, () => attempt(`${as(adm)} SELECT review_visit_payment('${vp}', true)`)), attempt(`${as(pros[0])} SELECT transition_booking('${mine}', 'on_the_way')`)]);
check(verified.slice(0, 5).filter((x) => x.ok).length === 1 && sql(`SELECT count(*) || '/' || sum(t.amount) FROM payment_transactions t JOIN payments p ON p.id = t.payment_id WHERE p.booking_id = '${mine}'`) === "1/50.00", "the visit charge is counted once");
if (!verified[5].ok) sql(`${as(pros[0])} SELECT transition_booking('${mine}', 'on_the_way')`);
const code = last(sql(`${as(owner)} SELECT my_arrival_code('${mine}')`));
const wrong = code === "0000" ? "1111" : "0000";
const guesses = await Promise.all(Array.from({ length: N }, () => attempt(`${as(pros[0])} SELECT confirm_arrival_code('${mine}', '${wrong}')`)));
check(sql(`SELECT count(*) FROM booking_code_attempts WHERE booking_id = '${mine}'`) === "5" && guesses.every((x) => x.ok), "twelve guesses at once still count as five tries");
sql(`ALTER TABLE booking_code_attempts DISABLE TRIGGER USER; DELETE FROM booking_code_attempts WHERE booking_id = '${mine}'; ALTER TABLE booking_code_attempts ENABLE TRIGGER USER`);
const arrive = await Promise.all(Array.from({ length: 6 }, () => attempt(`${as(pros[0])} SELECT confirm_arrival_code('${mine}', '${code}')->>'ok'`)));
check(arrive.filter((x) => last(x.out) === "true").length === 1 && sql(`SELECT count(*) FROM visit_fees WHERE booking_id = '${mine}'`) === "1", "arrival is confirmed once");
sql(`INSERT INTO booking_attachments(booking_id, kind, storage_path, mime_type, size_bytes, uploaded_by) VALUES ('${mine}', 'after', '${mine}/x.jpg', 'image/jpeg', 1, '${pros[0]}')`);
sql(`${as(pros[0])} SELECT transition_booking('${mine}', 'in_progress'); SELECT transition_booking('${mine}', 'work_completed')`);
const otp = JSON.parse(last(sql(`${as(owner)} SELECT my_completion_code('${mine}')`))).code;
const done = await Promise.all(Array.from({ length: 6 }, () => attempt(`${as(pros[0])} SELECT confirm_completion('${mine}', '${otp}')->>'ok'`)));
check(done.filter((x) => last(x.out) === "true").length === 1 && sql(`SELECT status FROM bookings WHERE id = '${mine}'`) === "closed", "a job is completed once");
const rated = await Promise.all(Array.from({ length: 6 }, () => attempt(`${as(owner)} SELECT submit_review('${mine}', 5)`)));
check(rated.filter((x) => x.ok).length === 1, "one rating from many taps");
const payouts = await Promise.all(Array.from({ length: 6 }, (_, i) => attempt(`${as(adm)} SELECT record_pro_payout('${p1}', 30, 'RACEPAY${i}')`)));
check(payouts.filter((x) => x.ok).length === 1, "a Pro's share is paid out once");

// Approve against cancel against the sweeper: one clear result.
const j4 = last(sql(req(2, 12, "10:00", "Ants near the lift")));
const cancelled = await Promise.all([attempt(`${as(cust[2])} SELECT transition_booking('${j4}', 'cancelled', 'Changed my mind')`), attempt(`${as(adm)} SELECT t_give('${j4}', '${p2}')`), attempt("SET ROLE service_role; SELECT tt_sweep_jobs()")]);
const end = sql(`SELECT status || '/' || (pro_id IS NOT NULL) FROM bookings WHERE id = '${j4}'`);
check(cancelled[0].ok !== cancelled[1].ok && end === (cancelled[0].ok ? "cancelled/false" : "assigned/true") && cancelled.every((x) => !/deadlock/.test(x.err)), `cancel against approval ends in one state (${end})`);
// Our team approves and the system picks. Many clicks, two requests, two Pros.
const pair = await Promise.all([4, 5].map(async (i) => last((await attempt(req(i, 14, "10:00", "Ants near the stairs"))).out)));
const clicks = await Promise.all(Array.from({ length: N }, (_, i) => attempt(`${as(adm)} SELECT approve_booking('${pair[i % 2]}')->>'assigned'`)));
check(clicks.filter((x) => x.ok && last(x.out) === "true").length === 2 && clicks.every((x) => x.ok || /not waiting for approval/.test(x.err)), `two requests approved ${N} times at once are approved once each`);
check(sql(`SELECT count(DISTINCT pro_id) || '/' || count(*) FROM bookings WHERE id IN ('${pair.join("','")}') AND status = 'assigned'`) === "2/2", "and each gets a Pro of its own");
check(sql(`SELECT count(*) FROM notifications WHERE entity_id IN ('${pair.join("','")}') AND event = 'booking.assigned' AND user_id IN ('${pros[0]}', '${pros[1]}')`) === "2", "each Pro is told once");
// Three urgent requests, two Pros: somebody has to be told no.
sql(`UPDATE service_categories SET allow_emergency = true WHERE id = '${cat}'`);
const hurry = [6, 7, 8].map((i) => last(sql(`${as(cust[i])} SELECT t_book('${addrs[i]}', '${cat}', NULL, 'Wasps in the room now', 'emergency', NULL, NULL, NULL, 150, '${soc}')->>'id'`)));
const yes = await Promise.all(hurry.map((j) => attempt(`${as(adm)} SELECT approve_booking('${j}')->>'assigned'`)));
check(yes.every((x) => x.ok) && yes.filter((x) => last(x.out) === "true").length === 2 && sql(`SELECT count(*) FROM bookings WHERE id IN ('${hurry.join("','")}') AND status = 'open' AND pro_id IS NULL AND approved_at IS NULL`) === "1", "three urgent requests, two free Pros: two confirmed, one still waiting");
// Approve against the Pro going off duty, and against cancelling.
const j6 = last(sql(req(9, 14, "16:00", "Ants near the roof")));
sql(`UPDATE pros SET availability = 'off_duty' WHERE id = '${p2}'`);
const off = await Promise.all([attempt(`${as(adm)} SELECT approve_booking('${j6}')->>'assigned'`), attempt(`UPDATE pros SET availability = 'off_duty' WHERE id = '${p1}'`), attempt(`${as(cust[9])} SELECT transition_booking('${j6}', 'cancelled', 'Changed my mind')`)]);
check(["assigned/true", "open/false", "cancelled/false"].includes(sql(`SELECT status || '/' || (pro_id IS NOT NULL) FROM bookings WHERE id = '${j6}'`)) && off.every((x) => !/deadlock/.test(x.err)), "approve, off duty and cancel at once end in one clear state");
sql(`UPDATE pros SET availability = 'available' WHERE id IN ('${p1}', '${p2}'); UPDATE bookings SET status = 'cancelled', cancel_reason = 'test over', cancelled_at = now() WHERE id IN ('${hurry.join("','")}', '${pair.join("','")}', '${j6}') AND status <> 'cancelled'`);

// Losing society approval while being given a job.
const j5 = last(sql(req(3, 13, "10:00", "Ants near the gate")));
const m2 = sql(`SELECT id FROM society_pros WHERE pro_id = '${p2}'`);
const pull = await Promise.all([attempt(`${as(adm)} SELECT t_give('${j5}', '${p2}')`), attempt(`${as(adm)} SELECT society_decide('${m2}', 'suspend', 'Resident complaint')`)]);
check(pull[1].ok && sql(`SELECT count(*) FROM bookings WHERE pro_id = '${p2}' AND status = 'assigned'`) === "0" && pull.every((x) => !/deadlock/.test(x.err)), "a Pro who loses approval keeps no waiting job");

// A second Pro's share, decided and paid by several people at once.
const paid0 = Number(sql(`SELECT (tt_pro_payable('${p2}')).earned`));
const extra = last(sql(`INSERT INTO extra_visit_shares(booking_id, pro_id, first_pro_id, amount_paise) VALUES ('${mine}', '${p2}', '${p1}', 3000) RETURNING id`));
const decided = await Promise.all(Array.from({ length: 8 }, (_, i) => attempt(`${as(adm)} SELECT decide_extra_share('${extra}', ${i % 2 === 0}, 'Checked with both')`)));
const agreed = sql(`SELECT status FROM extra_visit_shares WHERE id = '${extra}'`);
check(decided.filter((x) => x.ok).length === 1 && Number(sql(`SELECT (tt_pro_payable('${p2}')).earned`)) === paid0 + (agreed === "approved" ? 3000 : 0), `a second Pro's share is decided once (${agreed})`);
sql(`UPDATE extra_visit_shares SET status = 'approved' WHERE id = '${extra}'`);
const twice = await Promise.all(Array.from({ length: 6 }, (_, i) => attempt(`${as(adm)} SELECT record_pro_payout('${p2}', 30, 'RACEXTRA${i}')`)));
check(twice.filter((x) => x.ok).length === 1, "and paid once");
// The alert job running over itself tells each person once.
await Promise.all(Array.from({ length: 5 }, () => attempt("SET ROLE service_role; SELECT tt_sweep_jobs()")));
check(sql("SELECT count(*) FROM (SELECT 1 FROM notifications WHERE event IN ('job.late', 'job.overrun', 'payment.pending', 'job.invalid_state') GROUP BY user_id, event, entity_id, dedupe_key HAVING count(*) > 1) x") === "0", "overlapping alert runs never repeat an alert");

// Refunds: the paid amount can't go out twice.
const refunds = await Promise.all(Array.from({ length: 6 }, () => attempt(`${as(adm)} SELECT record_refund('${job}', 50, 'Race refund')`)));
check(Number(sql(`SELECT amount_refunded FROM payments WHERE booking_id = '${job}'`)) <= 50 && refunds.every((r) => !/deadlock/.test(r.err)), `cash refund is bounded (${refunds.filter((r) => r.ok).length} ok)`);

// Two people double-tapping "Raise complaint", and two email workers.
const complaints = await Promise.all(Array.from({ length: 6 }, () => attempt(`${as(cus)} SELECT raise_complaint('${job}', 'Pests are back', 'They came back overnight')`)));
check(complaints.filter((r) => r.ok).length === 1, "one complaint from many taps");
sql(`SELECT tt_notify('${cus}', 'race.mail', 'Mail ' || i, 'x', '/', 'x', NULL, 'race' || i) FROM generate_series(1, 400) i`);
// Ten minutes later. The daily limit is exact however many workers run.
sql("UPDATE notification_delivery_logs SET status = 'skipped' WHERE channel = 'email' AND status = 'queued' AND notification_id NOT IN (SELECT id FROM notifications WHERE event = 'race.mail'); UPDATE notification_delivery_logs SET next_attempt_at = now() WHERE channel = 'email' AND status = 'queued'; UPDATE notification_delivery_logs SET updated_at = now() - interval '2 days' WHERE channel = 'email' AND status <> 'queued'; UPDATE alert_worker SET email_daily_limit = 250");
const mail = await Promise.all(Array.from({ length: 6 }, () => attempt("SET ROLE service_role; SELECT delivery_id FROM tt_claim_email_batch(50)")));
const ids = mail.flatMap((r) => r.out.split("\n").filter(Boolean));
check(ids.length > 0 && new Set(ids).size === ids.length, `parallel email workers never take the same email (${ids.length})`);
check(ids.length === 250, `and never go over the daily limit (${ids.length} of 250)`);
if (failed) process.exit(1);
