-- Security and business-rule hardening (20261231000900): every rule here is
-- tried through the database directly, the way someone skipping the app would.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set adm '''10000000-0000-0000-0000-000000000001'''
\set cus '''90000000-0000-0000-0000-000000000001'''
\set prou '''90000000-0000-0000-0000-000000000002'''
\set pru2 '''90000000-0000-0000-0000-000000000003'''
\set out '''90000000-0000-0000-0000-000000000004'''
\set sup '''90000000-0000-0000-0000-000000000005'''
\set ops '''90000000-0000-0000-0000-000000000006'''
\set fin '''90000000-0000-0000-0000-000000000007'''
INSERT INTO auth.users(id, email, email_confirmed_at, raw_user_meta_data) VALUES (:cus, 'h1@tt.test', now(), '{}'), (:prou, 'h2@tt.test', now(), '{}'), (:pru2, 'h3@tt.test', now(), '{}'),
  (:out, 'h4@tt.test', now(), '{"role":"super_admin","is_staff":true,"permissions":["staff.manage"]}'), (:sup, 'h5@tt.test', now(), '{}'), (:ops, 'h6@tt.test', now(), '{}'), (:fin, 'h7@tt.test', now(), '{}');
INSERT INTO public.staff_members(user_id) VALUES (:sup), (:ops), (:fin);
INSERT INTO public.staff_roles(user_id, role_id) SELECT u, r.id FROM (VALUES (:sup::uuid, 'support'), (:ops::uuid, 'operations'), (:fin::uuid, 'finance')) v(u, k) JOIN public.roles r ON r.key = v.k;
INSERT INTO public.service_areas(pincode, area_name, city) VALUES ('411059', 'Hard', 'Pune') ON CONFLICT DO NOTHING;
UPDATE public.app_settings SET business_upi_id = NULL, max_active_jobs_per_pro = 10;
SELECT id AS cat FROM public.service_categories WHERE slug = 'pest-control' \gset
SELECT id AS cat2 FROM public.service_categories WHERE slug = 'plumber' \gset
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 13) AS d \gset

-- ---------------------------------------------------------------------------
-- Verification: a real ID, checked by somebody else, for as long as they work.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.save_pro_profile('Hard Pro', '+919861000001', NULL, 3, ARRAY[:'cat']::uuid[], 'Hard', '411059', 18.59, 73.73, 10, NULL, 'hard@upi') AS p \gset
SELECT set_config('request.jwt.claim.sub', :pru2, false);
SELECT public.save_pro_profile('Second Pro', '+919861000002', NULL, 3, ARRAY[:'cat']::uuid[], 'Hard', '411059', 18.59, 73.73, 10, NULL, 'HARD@upi') AS p2 \gset
RESET ROLE;
INSERT INTO storage.objects(bucket_id, name, owner, owner_id, metadata) SELECT b, u || '/' || n, u::uuid, u, '{"mimetype":"image/jpeg","size":1000}'
FROM (VALUES ('pro-documents', :prou, 'id.jpg'), ('pro-documents', :prou, 'id2.jpg'), ('pro-photos', :prou, 'me.jpg'), ('pro-photos', :prou, 'other.jpg'), ('pro-documents', :pru2, 'id.jpg')) v(b, u, n);
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.set_pro_photo(:prou || '/me.jpg');
SELECT public.add_pro_document('id_proof', :prou || '/id.jpg') AS doc \gset
SELECT public.submit_pro_application();
SELECT public.t_expect('SELECT public.set_my_availability(''available'')', 'P0001', 'pending pro goes on duty');

-- Even if a Pro account somehow held staff rights, it could not approve itself.
RESET ROLE;
SELECT public.t_expect(format('INSERT INTO public.staff_members(user_id) VALUES (%L)', :prou), 'P0001', 'a Pro account becomes staff');
ALTER TABLE public.staff_members DISABLE TRIGGER trg_staff_not_pro;
INSERT INTO public.staff_members(user_id) VALUES (:prou);
INSERT INTO public.staff_roles(user_id, role_id) SELECT :prou, id FROM public.roles WHERE key = 'super_admin';
SET ROLE authenticated;
SELECT public.t_expect(format('SELECT public.review_pro_document(%L, ''verified'')', :'doc'), '42501', 'staff verifies own document');
SELECT public.t_expect(format('SELECT public.review_pro(%L, ''approve'')', :'p'), '42501', 'staff approves own account');
RESET ROLE;
DELETE FROM public.staff_roles WHERE user_id = :prou; DELETE FROM public.staff_members WHERE user_id = :prou;
ALTER TABLE public.staff_members ENABLE TRIGGER trg_staff_not_pro;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :sup, false);
SELECT public.t_expect(format('SELECT public.review_pro(%L, ''approve'')', :'p'), '42501', 'support approves a Pro');
SELECT set_config('request.jwt.claim.sub', :ops, false);
SELECT public.review_pro_document(:'doc', 'verified'); SELECT public.review_pro(:'p', 'approve');
SELECT public.t_assert((SELECT status = 'approved' AND approved_by = :ops::uuid AND approved_at IS NOT NULL FROM public.pros WHERE id = :'p'), 'approval records who and when');
SELECT set_config('request.jwt.claim.sub', :prou, false); SELECT public.set_my_availability('available');

-- Payout IDs: the Pro, verifiers and finance. Never support, customers or other Pros.
SELECT public.t_assert(public.pro_payout()->>'upi_id' = 'hard@upi' AND public.pro_payout()->'shared_with' = 'null'::jsonb, 'pro reads own payout only');
SELECT public.t_assert(public.pro_payout(:'p2') IS NULL, 'pro reads another payout');
SELECT set_config('request.jwt.claim.sub', :sup, false);
SELECT public.t_assert((SELECT count(*) FROM public.pros WHERE id = :'p') = 1 AND public.pro_payout(:'p') IS NULL, 'support opens the Pro but not the payout');
SELECT set_config('request.jwt.claim.sub', :fin, false);
SELECT public.t_assert(public.pro_payout(:'p')->'shared_with' = jsonb_build_array(:'p2'), 'finance sees a shared UPI ID');

-- ---------------------------------------------------------------------------
-- Jobs
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.save_address(NULL, 'Home', 'Hattie Private', '+919861000009', '9 Secret Street', NULL, NULL, 'Hard', 'Pune', 'MH', '411059', 18.59, 73.73, 'gps') AS a \gset
SELECT public.t_book(:'a', :'cat', NULL, 'Ants in room one', 'normal', :'d', '08:00', NULL, 50)->>'id' AS b1 \gset
SELECT public.t_book(:'a', :'cat', NULL, 'Ants in room two', 'normal', :'d', '10:00', NULL, 50)->>'id' AS b2 \gset
SELECT public.t_book(:'a', :'cat', NULL, 'Ants in room three', 'normal', :'d', '12:00', NULL, 50)->>'id' AS b3 \gset
SELECT public.t_book(:'a', :'cat', NULL, 'Ants in room four', 'normal', :'d', '14:00', NULL, 50)->>'id' AS b4 \gset

-- Address privacy, before and after.
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_assert((SELECT count(*) FROM public.pro_jobs()) = 0, 'requests waiting for approval are not shown to Pros');
SELECT public.t_assert(public.job_contact(:'b1') IS NULL AND NOT EXISTS (SELECT 1 FROM public.bookings WHERE id = :'b1'), 'no contact before the job is theirs');
SELECT public.t_assert((SELECT count(*) FROM public.addresses) = 0, 'pro reads addresses');
SELECT public.t_old_job(:'b1');
SELECT public.t_assert(public.job_contact(:'b1')->>'phone' = '+919861000009', 'contact once assigned');

-- Identity can't change under a waiting customer; afterwards it needs a new check.
SELECT public.t_expect(format('SELECT public.save_pro_profile(''New Name'', ''+919861000001'', NULL, 3, ARRAY[%L]::uuid[], ''Hard'', ''411059'', 18.59, 73.73, 10, NULL, ''hard@upi'')', :'cat'), 'P0001', 'name changed with a job in hand');
SELECT public.t_expect(format('SELECT public.set_pro_photo(%L)', :prou || '/other.jpg'), 'P0001', 'photo swapped with a job in hand');
SELECT public.save_pro_profile('Hard Pro', '+919861000001', NULL, 3, ARRAY[:'cat']::uuid[], 'Hard', '411059', 18.59, 73.73, 10, NULL, 'moved@upi');
RESET ROLE;
SELECT public.t_assert((SELECT status FROM public.pros WHERE id = :'p') = 'approved'
  AND EXISTS (SELECT 1 FROM public.notifications WHERE user_id = :ops AND event = 'pro.details_changed')
  AND EXISTS (SELECT 1 FROM public.notifications WHERE user_id = :prou AND event = 'account.security'), 'payout change alerts staff and the Pro');
SET ROLE authenticated;

-- Releasing over and over: customers are protected first, then the Pro is paused.
SELECT public.release_booking(:'b1', 'Bike broke down');
SELECT public.t_assert(public.job_contact(:'b1') IS NULL, 'contact gone after release');
SELECT set_config('request.jwt.claim.sub', :ops, false);
SELECT public.t_assert((SELECT excluded FROM public.suggest_pros(:'b1') WHERE pro_id = :'p'), 'our team sees who gave the job back');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_old_job(:'b2'); SELECT public.release_booking(:'b2', 'Changed my mind');
SELECT public.t_old_job(:'b3'); SELECT public.release_booking(:'b3', 'Changed my mind');
RESET ROLE;
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.notifications WHERE event = 'pro.releases' AND user_id = :ops), 'staff hear about it');
UPDATE public.booking_pro_exclusions SET created_at = now() - interval '25 hours' WHERE pro_id = :'p';
SET ROLE authenticated;
SELECT public.t_old_job(:'b4');

-- Losing the ID means losing the badge, and unstarted jobs find another Pro.
SELECT set_config('request.jwt.claim.sub', :ops, false);
SELECT public.review_pro_document(:'doc', 'rejected', 'The ID belongs to someone else');
SELECT public.t_assert((SELECT status = 'rejected' AND availability = 'off_duty' FROM public.pros WHERE id = :'p'), 'ID withdrawn, no longer verified');
SELECT public.t_assert((SELECT status = 'open' AND pro_id IS NULL FROM public.bookings WHERE id = :'b4'), 'their job is open again');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT set_config('request.jwt.claim.sub', :ops, false);
SELECT public.t_expect(format('SELECT public.t_give(%L, %L)', :'b4', :'p'), 'P0001', 'unverified pro is given a job');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_expect('SELECT public.set_my_availability(''available'')', 'P0001', 'unverified pro goes on duty');
SELECT public.add_pro_document('id_proof', :prou || '/id2.jpg') AS doc2 \gset
SELECT public.submit_pro_application();
SELECT set_config('request.jwt.claim.sub', :ops, false);
SELECT public.review_pro_document(:'doc2', 'verified'); SELECT public.review_pro(:'p', 'approve');
SELECT public.review_pro(:'p', 'suspend', 'Complaint under review');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT set_config('request.jwt.claim.sub', :ops, false);
SELECT public.t_expect(format('SELECT public.t_give(%L, %L)', :'b4', :'p'), 'P0001', 'suspended pro is given a job');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_expect('SELECT public.set_my_availability(''available'')', 'P0001', 'suspended pro goes on duty');
SELECT set_config('request.jwt.claim.sub', :ops, false);
SELECT public.review_pro_document(:'doc2', 'rejected', 'Expired card');
SELECT public.review_pro(:'p', 'reinstate');
SELECT public.t_assert((SELECT status FROM public.pros WHERE id = :'p') = 'pending', 'reinstated without a valid ID goes to review');
SELECT public.review_pro_document(:'doc2', 'verified'); SELECT public.review_pro(:'p', 'approve');
SELECT set_config('request.jwt.claim.sub', :prou, false); SELECT public.set_my_availability('available');
SELECT public.set_pro_photo(:prou || '/other.jpg');
SELECT public.t_assert((SELECT status = 'pending' AND availability = 'off_duty' FROM public.pros WHERE id = :'p'), 'a new photo needs a new check');
SELECT set_config('request.jwt.claim.sub', :ops, false); SELECT public.review_pro(:'p', 'approve');
SELECT set_config('request.jwt.claim.sub', :prou, false); SELECT public.set_my_availability('available');

-- ---------------------------------------------------------------------------
-- Nobody is left waiting in silence once the time has passed.
RESET ROLE;
DELETE FROM public.booking_pro_exclusions WHERE pro_id = :'p';
SET ROLE authenticated; SELECT public.t_old_job(:'b2'); RESET ROLE;
UPDATE public.bookings SET preferred_start = now() - interval '3 hours', preferred_end = now() - interval '1 hour' WHERE id IN (:'b1', :'b2');
SET ROLE service_role; SELECT public.tt_sweep_jobs(); SELECT public.tt_sweep_jobs(); RESET ROLE;
SELECT public.t_assert((SELECT count(*) FROM public.notifications WHERE user_id = :cus AND event = 'booking.missed') = 2, 'customer told once per missed visit');
SELECT public.t_assert((SELECT count(*) FROM public.notifications WHERE user_id = :ops AND event = 'job.missed') = 2, 'staff told once per missed visit');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.reschedule_booking(:'b2', :'d', '16:00');
SELECT public.t_assert((SELECT status = 'open' AND missed_alerted_at IS NULL FROM public.bookings WHERE id = :'b2'), 'a no-show can be moved by the customer');
SELECT public.t_expect(format('SELECT public.reschedule_booking(%L, %L, ''16:00'')', :'b1', '2020-01-01'), 'P0001', 'moved into the past');
SELECT public.reschedule_booking(:'b1', :'d', '08:00'); SELECT public.reschedule_booking(:'b1', :'d', '10:00'); SELECT public.reschedule_booking(:'b1', :'d', '08:00');
SELECT public.reschedule_booking(:'b1', :'d', '10:00'); SELECT public.reschedule_booking(:'b1', :'d', '08:00');
SELECT public.t_expect(format('SELECT public.reschedule_booking(%L, %L, ''10:00'')', :'b1', :'d'), 'P0001', 'a sixth move');
SELECT set_config('request.jwt.claim.sub', :ops, false);
SELECT public.reschedule_booking(:'b1', :'d', '10:00', 'Customer called');

-- ---------------------------------------------------------------------------
-- Work, estimates, reopening
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_old_job(:'b1');
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''in_progress'')', :'b1'), 'P0001', 'skips arrival');
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''work_completed'')', :'b1'), 'P0001', 'completes before starting');
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''closed'')', :'b1'), 'P0001', 'pro closes the job');
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''cancelled'', ''nope'')', :'b1'), 'P0001', 'pro cancels for the customer');
SELECT public.mark_arrived(:'b1');
SELECT public.t_expect(format('SELECT public.confirm_visit(%L)', :'b1'), '42501', 'pro confirms own arrival');
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''in_progress'')', :'b1'), 'P0001', 'works before the visit is confirmed');
SELECT set_config('request.jwt.claim.sub', :cus, false); SELECT public.confirm_visit(:'b1');
SELECT public.t_expect(format('SELECT public.confirm_visit(%L)', :'b1'), 'P0001', 'arrival confirmed twice');
SELECT public.t_assert((SELECT count(*) FROM public.visit_fees) = 0, 'customer never reads the fee split');
RESET ROLE; SELECT public.t_assert((SELECT count(*) FROM public.visit_fees WHERE booking_id = :'b1') = 1, 'one visit charge'); SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.record_payment(:'b1', 50, 'cash');
SELECT public.transition_booking(:'b1', 'in_progress');
SELECT public.submit_estimate(:'b1', 'Replace trap', '[{"kind":"material","description":"Trap","quantity":1,"unit_price":300}]') AS x \gset
SELECT id AS e1 FROM public.booking_estimates WHERE booking_id = :'b1' AND status = 'pending' \gset
SELECT public.t_expect(format('SELECT public.decide_estimate(%L, true, ''ok'')', :'e1'), '42501', 'pro approves own estimate');
SELECT public.t_expect(format('UPDATE public.booking_estimates SET status = ''approved'' WHERE id = %L', :'e1'), '42501', 'pro edits the estimate row');
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''work_completed'')', :'b1'), 'P0001', 'finishes with an estimate undecided');
SELECT public.t_expect(format('SELECT public.submit_estimate(%L, ''Free money'', ''[{"kind":"labour","description":"x","quantity":1,"unit_price":-50}]'')', :'b1'), 'P0001', 'negative line');
SELECT set_config('request.jwt.claim.sub', :out, false);
SELECT public.t_expect(format('SELECT public.decide_estimate(%L, true, ''ok'')', :'e1'), '42501', 'stranger approves an estimate');
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.decide_estimate(:'e1', false, 'Too costly');
SELECT public.t_expect(format('SELECT public.decide_estimate(%L, true)', :'e1'), 'P0001', 'rejected estimate approved later');
SELECT public.t_assert((SELECT amount_payable FROM public.payments WHERE booking_id = :'b1') = 50, 'rejected work is not charged');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.submit_estimate(:'b1', 'Replace trap, cheaper', '[{"kind":"material","description":"Trap","quantity":1,"unit_price":200}]');
SELECT id AS e2 FROM public.booking_estimates WHERE booking_id = :'b1' AND status = 'pending' \gset
SELECT set_config('request.jwt.claim.sub', :sup, false);
SELECT public.t_expect(format('SELECT public.decide_estimate(%L, true)', :'e2'), 'P0001', 'staff approve without saying how');
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.decide_estimate(:'e2', true);
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.transition_booking(:'b1', 'work_completed');
SELECT public.t_assert((SELECT amount_payable FROM public.payments WHERE booking_id = :'b1') = 250, 'visit plus the approved version only');
SELECT public.t_expect(format('SELECT public.record_payment(%L, 201, ''cash'')', :'b1'), 'P0001', 'collects more than is due');
SELECT public.t_expect(format('SELECT public.record_payment(%L, 200, ''gateway'')', :'b1'), 'P0001', 'pro forges an online payment');
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.t_expect(format('SELECT public.record_payment(%L, 200, ''cash'')', :'b1'), '42501', 'customer marks own job paid');
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''in_progress'')', :'b1'), 'P0001', 'reopens without a reason');
SELECT public.transition_booking(:'b1', 'in_progress', 'Ants came back');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.transition_booking(:'b1', 'work_completed'); SELECT public.record_payment(:'b1', 200, 'cash');
SELECT public.t_expect(format('SELECT public.record_payment(%L, 200, ''cash'')', :'b1'), 'P0001', 'final payment recorded twice');

-- Complaint and revisit
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.raise_complaint(:'b4', 'No one came', 'Still waiting for somebody')->>'id' AS c0 \gset
SELECT public.raise_complaint(:'b1', 'Ants are back', 'They came back the next day', true)->>'id' AS c1 \gset
SELECT public.t_expect(format('SELECT public.raise_complaint(%L, ''Again'', ''The same thing again'')', :'b1'), 'P0001', 'second open complaint');
SELECT set_config('request.jwt.claim.sub', :sup, false);
SELECT public.t_expect(format('SELECT public.create_revisit(%L, %L, ''16:00'')', :'c0', :'d'), 'P0001', 'revisit for work that never happened');
SELECT public.create_revisit(:'c1', :'d', '16:00')->>'id' AS rv \gset
SELECT public.t_expect(format('SELECT public.create_revisit(%L, %L, ''16:00'')', :'c1', :'d'), 'P0001', 'two revisits for one complaint');
SELECT public.t_assert((SELECT visit_fee = 0 AND base_amount = 0 AND revisit_of = :'b1'::uuid FROM public.bookings WHERE id = :'rv'), 'revisit is free and linked');
SELECT public.update_complaint(:'c1', 'resolved', 'Revisit booked');
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.update_complaint(:'c1', 'open', 'Not solved');
SELECT public.t_expect(format('SELECT public.update_complaint(%L, ''resolved'', ''done'')', :'c1'), 'P0001', 'customer resolves for staff');
SELECT public.t_expect(format('SELECT public.update_complaint(%L, ''open'', ''secret'', true)', :'c1'), '42501', 'customer writes an internal note');
RESET ROLE;
INSERT INTO public.complaint_history(complaint_id, from_status, to_status, note, actor_id) SELECT :'c1', 'open', 'open', 'spam', :cus FROM generate_series(1, 20);
SET ROLE authenticated;
SELECT public.t_expect(format('SELECT public.update_complaint(%L, ''open'', ''more spam'')', :'c1'), 'P0001', 'endless comments');

-- Photos: the Pro's access ends with the job.
RESET ROLE;
INSERT INTO storage.objects(bucket_id, name, owner, owner_id, metadata) VALUES ('booking-media', :'b1' || '/a.jpg', :cus, :cus, '{"mimetype":"image/jpeg","size":10}');
SET ROLE authenticated;
SELECT public.add_booking_attachments(:'b1', 'issue', ARRAY[:'b1' || '/a.jpg']);
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_assert((SELECT count(*) FROM public.booking_attachments WHERE booking_id = :'b1') = 2, 'pro sees photos during the job');
SELECT public.t_expect(format('SELECT public.add_booking_attachments(%L, ''issue'', ''{}'')', :'b1'), 'P0001', 'pro adds a customer photo');
SELECT set_config('request.jwt.claim.sub', :cus, false); SELECT public.transition_booking(:'b1', 'closed');
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''in_progress'', ''one more thing'')', :'b1'), 'P0001', 'closed job reopened');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.booking_attachments WHERE booking_id = :'b1') AND NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'booking-media')
  AND public.job_contact(:'b1') IS NULL AND NOT EXISTS (SELECT 1 FROM public.bookings WHERE id = :'b1'), 'closed job: no photos, contact or address for the Pro');

-- Upload limits and who may upload at all.
SELECT set_config('request.jwt.claim.sub', :out, false);
SELECT public.t_expect(format('INSERT INTO storage.objects(bucket_id, name, owner_id) VALUES (''pro-photos'', %L, %L)', :out || '/x.jpg', :out), '42501', 'non-pro uploads to the public bucket');
SELECT public.t_expect(format('INSERT INTO storage.objects(bucket_id, name, owner_id) VALUES (''booking-media'', %L, %L)', :'b2' || '/x.jpg', :out), '42501', 'stranger uploads into a job');
RESET ROLE;
INSERT INTO storage.objects(bucket_id, name, owner_id) SELECT 'pro-photos', :prou || '/f' || i || '.jpg', :prou FROM generate_series(1, 18) i;
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_expect(format('INSERT INTO storage.objects(bucket_id, name, owner_id) VALUES (''pro-photos'', %L, %L)', :prou || '/more.jpg', :prou), '42501', 'photo folder is full');

-- ---------------------------------------------------------------------------
-- Money: staff can't refund themselves; records stay as written; roles hold.
RESET ROLE;
UPDATE public.bookings SET customer_id = :fin WHERE id = :'b1';
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', :fin, false);
SELECT public.t_expect(format('SELECT public.record_refund(%L, 50, ''for me'')', :'b1'), 'P0001', 'finance refunds own job');
SELECT public.t_expect(format('SELECT public.set_amount_payable(%L, 0, ''for me'')', :'b1'), 'P0001', 'finance zeroes own bill');
RESET ROLE; UPDATE public.bookings SET customer_id = :cus WHERE id = :'b1'; SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :sup, false);
SELECT public.t_expect(format('SELECT public.record_refund(%L, 50, ''goodwill'')', :'b1'), '42501', 'support refunds');
SELECT public.t_expect(format('SELECT public.set_amount_payable(%L, 0, ''goodwill'')', :'b1'), '42501', 'support changes the bill');
SELECT set_config('request.jwt.claim.sub', :ops, false);
SELECT public.t_expect(format('SELECT public.record_refund(%L, 50, ''goodwill'')', :'b1'), '42501', 'operations refunds');
SELECT set_config('request.jwt.claim.sub', :fin, false);
SELECT public.t_expect(format('SELECT public.t_give(%L, %L)', :'b3', :'p'), '42501', 'finance assigns jobs');
SELECT public.t_expect(format('SELECT public.review_pro(%L, ''suspend'', ''because'')', :'p'), '42501', 'finance suspends a Pro');
SELECT public.t_assert((SELECT count(*) FROM public.pro_documents) = 0, 'finance reads ID documents');
SELECT public.t_expect(format('SELECT public.record_refund(%L, 251, ''too much'')', :'b1'), 'P0001', 'refund above what was paid');
SELECT public.record_refund(:'b1', 100, 'Part refund'); SELECT public.record_refund(:'b1', 150, 'The rest');
SELECT public.t_expect(format('SELECT public.record_refund(%L, 1, ''and more'')', :'b1'), 'P0001', 'refund after everything went back');
RESET ROLE;
SELECT public.t_expect(q, '42501', q) FROM unnest(ARRAY['UPDATE public.refunds SET amount = 1', 'DELETE FROM public.payment_receipts', 'UPDATE public.estimate_approvals SET note = ''x''',
  'DELETE FROM public.payment_transactions', 'UPDATE public.visit_fee_entries SET pro_paise = 0', 'DELETE FROM public.audit_logs', 'UPDATE public.booking_status_history SET note = ''x''']) q;

-- Gateway disputes: known payments only, one alert per change, final means final.
SELECT set_config('request.jwt.claim.sub', '', false); SET ROLE service_role;
SELECT public.t_expect('SELECT public.tt_gateway_dispute(''disp_Test0001'', ''pay_nobody'', 100, ''open'', NULL, NULL)', 'P0002', 'dispute on an unknown payment');
SELECT public.tt_gateway_dispute('disp_Test0001', 'pay_1', 35000, 'open', 'goods_not_received', now() + interval '5 days');
SELECT public.tt_gateway_dispute('disp_Test0001', 'pay_1', 35000, 'open', 'goods_not_received', now() + interval '5 days');
SELECT public.tt_gateway_dispute('disp_Test0001', 'pay_1', 35000, 'lost', NULL, NULL);
SELECT public.tt_gateway_dispute('disp_Test0001', 'pay_1', 35000, 'open', NULL, NULL);
RESET ROLE;
SELECT public.t_assert((SELECT status FROM public.gateway_disputes) = 'lost' AND (SELECT count(*) FROM public.notifications WHERE event = 'payment.disputed' AND user_id = :fin) = 2, 'dispute state and alerts');

-- WhatsApp: the same number is not proof of the same person.
UPDATE auth.users SET phone = '919861000077', phone_confirmed_at = now() WHERE id = :cus;
SELECT public.t_assert((SELECT phone_verified_at IS NOT NULL FROM public.profiles WHERE id = :cus), 'fixture: verified phone');
SET ROLE service_role; SELECT public.tt_wa_receive('919861000077', 'wamid.h1', 'STATUS'); RESET ROLE;
SELECT public.t_assert((SELECT user_id IS NULL FROM public.whatsapp_contacts WHERE wa_id = '919861000077'), 'number match does not link');

-- Email queue: gives up, and hears a late opt-out.
UPDATE public.notification_delivery_logs SET status = 'skipped' WHERE status = 'queued';
SELECT public.tt_notify(:cus, 't.one', 'One', 'x', '/', 'x', NULL, 't1'); SELECT public.tt_notify(:cus, 't.two', 'Two', 'x', '/', 'x', NULL, 't2'); SELECT public.tt_notify(:cus, 't.three', 'Three', 'x', '/', 'x', NULL, 't3');
UPDATE public.notification_delivery_logs d SET attempts = 5 FROM public.notifications n WHERE n.id = d.notification_id AND n.event = 't.one';
-- Ten minutes later: email is the fallback.
UPDATE public.notification_delivery_logs SET next_attempt_at = now() WHERE channel = 'email' AND status = 'queued';
INSERT INTO public.notification_preferences(user_id, channel, event, enabled) VALUES (:cus, 'email', 't.two', false);
SET ROLE service_role;
SELECT public.t_assert((SELECT string_agg(title, ',') FROM public.tt_claim_email_batch(50)) = 'Three', 'only the wanted, retryable email is sent');
SELECT public.t_assert((SELECT count(*) FROM public.tt_claim_email_batch(50)) = 0, 'a claimed email is not sent twice');
RESET ROLE;
SELECT public.t_assert((SELECT string_agg(d.status::text, ',' ORDER BY n.event) FROM public.notification_delivery_logs d JOIN public.notifications n ON n.id = d.notification_id WHERE n.event LIKE 't.%') = 'failed,queued,skipped', 'failed and skipped are visible to staff');

-- Looking at private records leaves a trace; only staff can write one.
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', :sup, false);
SELECT public.log_private_view('job', :'b1'); SELECT public.log_private_view('job', :'b1');
SELECT set_config('request.jwt.claim.sub', :out, false);
SELECT public.t_expect('SELECT public.log_private_view(''job'')', '42501', 'customer writes to the audit log');
RESET ROLE;
SELECT public.t_assert((SELECT count(*) FROM public.audit_logs WHERE action = 'viewed.job' AND actor_id = :sup AND entity_id = :'b1') = 1, 'view logged once an hour');

-- ---------------------------------------------------------------------------
SELECT id AS super FROM public.roles WHERE key = 'super_admin' \gset
-- A signed-in stranger (whose own metadata claims to be a super admin) against
-- every table: no private rows, no writes.
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', :out, false);
SELECT public.t_assert(NOT public.is_staff() AND NOT public.has_permission('staff.manage') AND (public.my_context()->>'is_staff')::boolean IS NOT TRUE, 'metadata grants nothing');
SELECT public.t_expect(format('INSERT INTO public.staff_roles(user_id, role_id) VALUES (auth.uid(), %L)', :'super'), '42501', 'stranger gives themselves a role');
DO $$
DECLARE t text; n bigint; v_open text[] := ARRAY['society', 'service_categories', 'service_subcategories', 'service_pricing', 'service_areas', 'holidays', 'app_settings', 'roles', 'permissions', 'role_permissions'];
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1 LOOP
    IF NOT t = ANY (v_open) THEN
      BEGIN
        IF t = 'pros' THEN SELECT count(*) INTO n FROM public.pros;
        ELSE EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n; END IF;
        IF n > (t = 'profiles')::int THEN RAISE EXCEPTION 'ASSERTION FAILED: stranger reads % rows of %', n, t; END IF;
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    END IF;
    BEGIN
      EXECUTE format('DELETE FROM public.%I', t); GET DIAGNOSTICS n = ROW_COUNT;
      IF n > 0 THEN RAISE EXCEPTION 'ASSERTION FAILED: stranger deletes from %', t; END IF;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
END $$;
SELECT public.t_expect(q, '42501', q) FROM unnest(ARRAY[
  'INSERT INTO public.staff_members(user_id) VALUES (auth.uid())',
  'UPDATE public.bookings SET status = ''closed''', 'UPDATE public.payments SET status = ''paid''', 'INSERT INTO public.visit_fees(booking_id) VALUES (NULL)', 'UPDATE public.pros SET status = ''approved''',
  'SELECT public.tt_gateway_capture(''o'', ''p'', 1, ''INR'', ''upi'', ''live'', ''webhook'')', 'SELECT public.tt_wa_receive(''9198'', ''x'', ''x'')', 'SELECT public.tt_wa_link(''9198'', ''x'')']) q;
SELECT public.t_expect(format(q, :'b1'), '42501', q) FROM unnest(ARRAY[
  'SELECT public.transition_booking(%L, ''cancelled'', ''haha'')', 'SELECT public.confirm_visit(%L)', 'SELECT public.reschedule_booking(%L, current_date + 3, ''10:00'')', 'SELECT public.raise_complaint(%L, ''Mine now'', ''Give me the details'')',
  'SELECT public.mark_arrived(%L)', 'SELECT public.release_booking(%L, ''because'')', 'SELECT public.confirm_arrival_code(%L, ''1234'')', 'SELECT public.submit_estimate(%L, ''Extra work'', ''[]'')',
  'SELECT public.record_payment(%L, 1, ''cash'')', 'SELECT public.submit_review(%L, 1)', 'SELECT public.update_my_location(%L, 18, 73)', 'SELECT public.add_booking_attachments(%L, ''issue'', ''{}'')', 'SELECT public.add_internal_note(%L, ''hi'')']) q;
SELECT public.t_assert(public.job_contact(:'b1') IS NULL AND public.my_arrival_code(:'b1') IS NULL AND public.booking_payee(:'b1') IS NULL AND public.booking_visit_fee(:'b1') IS NULL
  AND public.booking_pro_card(:'b1') IS NULL AND public.booking_online_payments(:'b1') IS NULL, 'lookups return nothing to a stranger');
RESET ROLE;
\echo '  audit hardening: ok'
