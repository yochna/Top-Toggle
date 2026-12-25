-- What goes wrong around a booking: a Pro who never arrives, money that comes
-- late, a society that closes, staff with bookings of their own, codes used on
-- the wrong job. Found in the final audit; each of these failed before its fix.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set adm '''10000000-0000-0000-0000-000000000001'''
\set own '''93000000-0000-0000-0000-000000000001'''
\set sad '''93000000-0000-0000-0000-000000000002'''
\set sab '''93000000-0000-0000-0000-000000000003'''
\set cus '''93000000-0000-0000-0000-000000000004'''
\set cu2 '''93000000-0000-0000-0000-000000000005'''
\set u1  '''93000000-0000-0000-0000-000000000006'''
\set u2  '''93000000-0000-0000-0000-000000000007'''
INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x.id::uuid, x.mail, now() FROM (VALUES (:own, 'own@ae.test'), (:sad, 'sad@ae.test'), (:sab, 'sab@ae.test'), (:cus, 'cus@ae.test'), (:cu2, 'cu2@ae.test'), (:u1, 'u1@ae.test'), (:u2, 'u2@ae.test')) x(id, mail);
INSERT INTO public.staff_members(user_id) VALUES (:own);
INSERT INTO public.staff_roles(user_id, role_id) SELECT :own, id FROM public.roles WHERE key = 'super_admin';
INSERT INTO public.service_areas(pincode, area_name, city) VALUES ('411063', 'Edge', 'Pune') ON CONFLICT DO NOTHING;
UPDATE public.app_settings SET business_upi_id = 'team@okbank', business_name = 'Tap & Toggle';
SELECT id AS cat FROM public.service_categories WHERE slug = 'electrician' \gset
UPDATE public.service_categories SET estimated_duration_minutes = 60, allow_emergency = true WHERE id = :'cat';
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 9) AS d \gset

CREATE FUNCTION pg_temp.pro(p_user uuid, p_phone text, p_society uuid, p_admin uuid, p_cat uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid; m uuid; d uuid;
BEGIN
  PERFORM public.t_as(p_user);
  v := public.save_pro_profile('Edge ' || right(p_phone, 1), p_phone, NULL, 5, ARRAY[p_cat], 'Edge', '411063', NULL, NULL, 10, NULL, 'e' || right(p_phone, 1) || '@upi');
  INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('pro-documents', p_user || '/id.jpg', p_user, '{"mimetype":"image/jpeg","size":1000}');
  d := public.add_pro_document('id_proof', p_user || '/id.jpg'); PERFORM public.submit_pro_application(); m := public.apply_to_society(p_society);
  PERFORM public.t_as(p_admin);
  PERFORM public.review_pro_document(d, 'verified');
  PERFORM public.society_set_check(m, k, 'verified') FROM unnest(ARRAY['identity_document', 'photo_match', 'phone', 'address_society', 'experience', 'reference', 'skill']) k;
  PERFORM public.society_decide(m, 'approve');
  PERFORM public.t_as(p_user); PERFORM public.set_my_availability('available');
  RETURN v;
END $$;
-- Approved and paid, ready for the Pro to set off.
CREATE FUNCTION pg_temp.ready(p_booking uuid, p_pro uuid, p_staff uuid, p_ref text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.t_as(p_staff); PERFORM public.assign_booking(p_booking, p_pro);
  PERFORM public.record_payment(p_booking, (SELECT visit_fee FROM public.bookings WHERE id = p_booking), 'upi', p_ref);
END $$;

GRANT EXECUTE ON FUNCTION pg_temp.pro(uuid, text, uuid, uuid, uuid), pg_temp.ready(uuid, uuid, uuid, text) TO authenticated;
SET ROLE authenticated;
SELECT public.t_as(:adm);
SELECT public.save_society(NULL, 'Edge One', 'Edge', 'Pune', '411063', NULL, true) AS s1 \gset
SELECT public.save_society(NULL, 'Edge Two', 'Edge', 'Pune', '411063', NULL, true) AS s2 \gset
SELECT public.set_society_admin(:'s1', 'sad@ae.test', true); SELECT public.set_society_admin(:'s2', 'sab@ae.test', true);
SELECT pg_temp.pro(:u1, '+919893000001', :'s1', :sad, :'cat') AS p1 \gset
SELECT pg_temp.pro(:u2, '+919893000002', :'s1', :sad, :'cat') AS p2 \gset
SELECT public.t_as(:cus);
SELECT public.save_address(NULL, 'Home', 'Edie', '+919893000011', '', NULL, NULL, 'Edge', 'Pune', 'MH', '411063', NULL, NULL, 'none', true, '7', 'Edge One', :'s1') AS a \gset
SELECT public.t_as(:cu2);
SELECT public.save_address(NULL, 'Home', 'Eli', '+919893000012', '', NULL, NULL, 'Edge', 'Pune', 'MH', '411063', NULL, NULL, 'none', true, '8', 'Edge One', :'s1') AS a2 \gset

-- ---------------------------------------------------------------------------
-- 1. The Pro sets off and never arrives
SELECT public.t_as(:cus);
SELECT public.t_book(:'a', :'cat', NULL, 'Sockets keep sparking', 'normal', :'d', '10:00', NULL, 50, :'s1')->>'id' AS b \gset
SELECT public.t_as(:adm);
SELECT public.t_refuse(format('SELECT public.take_back_booking(%L, ''Not needed yet'')', :'b'), 'only after the Pro has set off', 'taken back before it was given');
SELECT pg_temp.ready(:'b', :'p1', :adm, '930000000001');
SELECT public.t_as(:cus); SELECT public.my_arrival_code(:'b') AS code1 \gset
SELECT public.t_as(:u1); SELECT public.transition_booking(:'b', 'on_the_way');
RESET ROLE;
UPDATE public.bookings SET preferred_start = now() - interval '3 hours', preferred_end = now() - interval '2 hours' WHERE id = :'b';
SELECT public.t_assert((public.tt_sweep_jobs()->>'stuck')::int >= 1, 'nobody hears that the Pro never came');
SELECT public.t_assert((public.tt_sweep_jobs()->>'stuck')::int = 0, 'told twice');
SELECT public.t_assert((SELECT count(*) FROM public.notifications WHERE user_id = :adm AND event = 'job.late' AND entity_id = :'b') = 1, 'one message to staff');
SET ROLE authenticated;
SELECT public.t_as(:cus); SELECT public.t_expect(format('SELECT public.take_back_booking(%L, ''Give me another'')', :'b'), '42501', 'customer takes the job back');
SELECT public.t_as(:u1); SELECT public.t_expect(format('SELECT public.take_back_booking(%L, ''Give me another'')', :'b'), '42501', 'Pro takes the job back');
SELECT public.t_as(:sad); SELECT public.t_expect(format('SELECT public.take_back_booking(%L, ''Give me another'')', :'b'), '42501', 'society admin takes the job back');
SELECT public.t_as(:adm);
SELECT public.t_refuse(format('SELECT public.take_back_booking(%L, '''')', :'b'), 'why', 'taken back without a reason');
SELECT public.take_back_booking(:'b', 'Phone switched off since morning');
SELECT public.t_assert((SELECT status = 'open' AND pro_id IS NULL AND visit_payment_status = 'paid' FROM public.bookings WHERE id = :'b'), 'waiting for another Pro, still paid');
SELECT public.t_as(:u1);
SELECT public.t_assert((SELECT count(*) FROM public.bookings WHERE id = :'b') = 0, 'the first Pro no longer sees the job');
SELECT public.t_expect(format('SELECT public.confirm_arrival_code(%L, %L)', :'b', :'code1'), '42501', 'the first Pro uses the old code');
SELECT public.t_as(:cus);
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.booking_status_history WHERE booking_id = :'b' AND event = 'released') AND NOT EXISTS (SELECT 1 FROM public.booking_status_history WHERE booking_id = :'b' AND note LIKE '%switched off%'), 'customer sees what happened, not the internal reason');
SELECT public.t_as(:adm);
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'b', :'p2'), 'time has passed', 'approved for a time that is over');
SELECT public.reschedule_booking(:'b', :'d', '10:00');
SELECT public.assign_booking(:'b', :'p2');
SELECT public.t_assert((SELECT visit_payment_status = 'paid' FROM public.bookings WHERE id = :'b'), 'nobody pays twice');

-- 2. Taken back in the middle of the work: the next Pro brings their own proof.
SELECT public.t_as(:u2); SELECT public.transition_booking(:'b', 'on_the_way');
SELECT public.t_as(:cus); SELECT public.my_arrival_code(:'b') AS code2 \gset
SELECT public.t_as(:u2); SELECT public.t_assert((public.confirm_arrival_code(:'b', :'code2')->>'ok')::boolean, 'new Pro, new code');
SELECT public.submit_estimate(:'b', 'New socket and wiring', '[{"kind":"labour","description":"Fitting","quantity":1,"unit_price":300}]') AS est \gset
SELECT public.t_as(:adm); SELECT public.t_refuse(format('SELECT public.review_pro(%L, ''deactivate'', ''Leaving'')', :'p2'), 'job', 'deactivated in the middle of a job');
SELECT public.take_back_booking(:'b', 'Pro fell ill at the house');
SELECT public.t_as(:cus);
SELECT public.t_assert((SELECT status::text FROM public.booking_estimates WHERE id = :'est') = 'superseded', 'an estimate from a Pro who left can still be approved');
SELECT public.t_refuse(format('SELECT public.decide_estimate(%L, true)', :'est'), 'no longer waiting', 'approves it anyway');
SELECT public.t_as(:adm); SELECT public.review_pro(:'p2', 'suspend', 'Complaint'); SELECT public.review_pro(:'p2', 'reinstate', 'Cleared up');
RESET ROLE;
DELETE FROM public.booking_pro_exclusions WHERE booking_id = :'b';
SET ROLE authenticated;
SELECT public.t_as(:adm); SELECT public.assign_booking(:'b', :'p1');
SELECT public.t_as(:u1); SELECT public.transition_booking(:'b', 'on_the_way');
SELECT public.t_as(:adm); SELECT public.office_confirm_arrival(:'b', 'Customer confirmed by phone');
SELECT public.t_as(:u1); SELECT public.transition_booking(:'b', 'in_progress');
RESET ROLE; INSERT INTO public.booking_attachments(booking_id, kind, storage_path, mime_type, size_bytes, uploaded_by, created_at) VALUES (:'b', 'after', :'b' || '/before-taken-back.jpg', 'image/jpeg', 1000, :u2, now() - interval '1 day'); SET ROLE authenticated;
SELECT public.t_as(:u1);
SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''work_completed'')', :'b'), 'photo of the finished work', 'finishes with another Pro''s photo');
INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('booking-media', :'b' || '/done.jpg', :u1, '{"mimetype":"image/jpeg","size":1000}');
SELECT public.add_booking_attachments(:'b', 'after', ARRAY[:'b' || '/done.jpg']);
SELECT public.transition_booking(:'b', 'work_completed');
SELECT public.t_as(:adm); SELECT public.t_refuse(format('SELECT public.take_back_booking(%L, ''Too late for this'')', :'b'), 'before the work is done', 'taken back after the work');

-- ---------------------------------------------------------------------------
-- 3. A code belongs to one job and one step
SELECT public.t_as(:cus); SELECT public.my_completion_code(:'b')->>'code' AS otp \gset
SELECT public.t_as(:cu2); SELECT public.t_book(:'a2', :'cat', NULL, 'Fan makes a noise', 'normal', :'d', '14:00', NULL, 50, :'s1')->>'id' AS c \gset
SELECT public.t_assert(public.my_completion_code(:'b') IS NULL AND public.my_arrival_code(:'b') IS NULL, 'another customer reads the codes');
SELECT pg_temp.ready(:'c', :'p1', :adm, '930000000002');
SELECT public.t_as(:u1); SELECT public.transition_booking(:'c', 'on_the_way');
SELECT public.t_refuse(format('SELECT public.confirm_completion(%L, %L)', :'c', :'otp'), 'Mark the work', 'one job''s completion code on another job');
SELECT public.t_as(:cu2); SELECT public.my_arrival_code(:'c') AS arr \gset
SELECT public.t_as(:u1);
SELECT public.t_assert(NOT coalesce((public.confirm_completion(:'b', :'arr')->>'ok')::boolean, false), 'arrival code completes a job');
SELECT public.t_assert((public.confirm_completion(:'b', :'otp')->>'ok')::boolean, 'the right code still works');
SELECT public.t_as(:cus); SELECT public.submit_review(:'b', 5);

-- ---------------------------------------------------------------------------
-- 4. Online money that arrives late
SELECT public.t_as(:cus);
SELECT public.t_book(:'a', :'cat', NULL, 'Lights flicker at night', 'normal', :'d', '17:00', NULL, 50, :'s1')->>'id' AS g \gset
SELECT public.t_as(:adm); SELECT public.assign_booking(:'g', :'p2');
RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SET ROLE service_role;
SELECT public.tt_gateway_prepare_order(:cus, :'g', 'test') AS o \gset
SELECT public.tt_gateway_attach_order((:'o'::jsonb->>'id')::uuid, 'order_LATE');
RESET ROLE; SET ROLE authenticated;
SELECT public.t_as(:u2); SELECT public.release_booking(:'g', 'My bike broke down');
RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SET ROLE service_role;
SELECT public.tt_gateway_capture('order_LATE', 'pay_LATE', 5000, 'INR', 'upi', 'test', 'webhook');
SELECT public.t_assert((public.tt_gateway_capture('order_LATE', 'pay_LATE', 5000, 'INR', 'upi', 'test', 'checkout')->>'repeat')::boolean, 'the same payment twice');
RESET ROLE;
SELECT public.t_assert((SELECT visit_payment_status = 'paid' AND status = 'open' FROM public.bookings WHERE id = :'g'), 'paid after the Pro gave it back');
SELECT public.t_assert((SELECT surplus_paise FROM public.gateway_payments WHERE gateway_payment_id = 'pay_LATE') = 0, 'the visit charge is reported as overpaid');
SET ROLE authenticated;
SELECT public.t_as(:cus); SELECT public.t_assert(public.booking_visit_payment(:'g')->>'status' = 'paid', 'asked to pay again');
-- A paid request that our team can't take is refunded, and somebody is told to do it.
SELECT public.t_as(:own); SELECT public.reject_booking(:'g', 'No Pro is available after all');
RESET ROLE;
SELECT public.t_assert((SELECT visit_payment_status FROM public.bookings WHERE id = :'g') = 'refund_due' AND EXISTS (SELECT 1 FROM public.notifications WHERE user_id = :adm AND entity_id = :'g' AND event = 'visit_payment.refund_due'), 'nobody is told to refund');
SELECT public.t_assert((SELECT body FROM public.notifications WHERE user_id = :cus AND entity_id = :'g' AND event = 'booking.rejected') LIKE '%refund%', 'customer is told about the refund');
-- And the same after a cancellation.
SET ROLE authenticated;
SELECT public.t_as(:cus); SELECT public.t_book(:'a', :'cat', NULL, 'Lights flicker at noon', 'normal', :'d', '17:00', NULL, 50, :'s1')->>'id' AS g2 \gset
SELECT public.t_as(:adm); SELECT public.assign_booking(:'g2', :'p2');
RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SET ROLE service_role;
SELECT public.tt_gateway_prepare_order(:cus, :'g2', 'test') AS o \gset
SELECT public.tt_gateway_attach_order((:'o'::jsonb->>'id')::uuid, 'order_LATE2');
RESET ROLE; SET ROLE authenticated; SELECT public.t_as(:adm); SELECT public.transition_booking(:'g2', 'cancelled', 'Customer asked by phone');
RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SET ROLE service_role; SELECT public.tt_gateway_capture('order_LATE2', 'pay_LATE2', 5000, 'INR', 'upi', 'test', 'webhook'); RESET ROLE;
SELECT public.t_assert((SELECT status = 'cancelled' AND visit_payment_status = 'refund_due' FROM public.bookings WHERE id = :'g2') AND (SELECT surplus_paise FROM public.gateway_payments WHERE gateway_payment_id = 'pay_LATE2') = 0, 'paid after cancelling: refund due, once');
-- A payment still being checked is not "you have not been charged".
SET ROLE authenticated;
SELECT public.t_as(:cus); SELECT public.t_book(:'a', :'cat', NULL, 'Lights flicker all day', 'normal', :'d', '17:00', NULL, 50, :'s1')->>'id' AS g3 \gset
SELECT public.t_as(:adm); SELECT public.assign_booking(:'g3', :'p2');
SELECT public.t_as(:cus); SELECT public.submit_visit_payment(:'g3', '930000000003');
SELECT public.t_as(:u2); SELECT public.release_booking(:'g3', 'My bike broke down');
SELECT public.t_as(:adm); SELECT public.reject_booking(:'g3', 'No Pro is available after all');
SELECT public.t_as(:cus);
SELECT public.t_assert((SELECT body FROM public.notifications WHERE entity_id = :'g3' AND event = 'booking.rejected') LIKE '%still checking your payment%', 'told "not charged" while a payment is being checked');
SELECT public.t_as(:adm); SELECT public.review_visit_payment((SELECT id FROM public.visit_payments WHERE booking_id = :'g3'), true);
SELECT public.t_assert((SELECT visit_payment_status FROM public.bookings WHERE id = :'g3') = 'refund_due', 'found later: refund due');

-- ---------------------------------------------------------------------------
-- 5. Staff with a booking of their own are customers on it
SELECT public.t_as(:own);
SELECT public.save_address(NULL, 'Home', 'Owner', '+919893000013', '', NULL, NULL, 'Edge', 'Pune', 'MH', '411063', NULL, NULL, 'none', true, '9', 'Edge One', :'s1') AS a3 \gset
SELECT public.t_book(:'a3', :'cat', NULL, 'Doorbell does not ring', 'normal', :'d', '12:00', NULL, 50, :'s1')->>'id' AS w \gset
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'w', :'p2'), 'your own job', 'approves own booking');
SELECT public.t_as(:adm); SELECT public.assign_booking(:'w', :'p2');
SELECT public.t_as(:own);
SELECT public.t_refuse(format('SELECT public.record_payment(%L, 50, ''upi'', ''930000000009'')', :'w'), 'your own job', 'records own payment');
SELECT public.t_refuse(format('SELECT public.waive_visit_charge(%L, ''My own'')', :'w'), 'your own job', 'waives own charge');
SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''cancelled'', ''Changed my mind'')', :'w'), 'cancellation request', 'cancels own approved booking as staff');
SELECT public.t_refuse(format('SELECT public.reschedule_booking(%L, %L, ''16:00'')', :'w', :'d'), 'already approved', 'moves own approved booking as staff');
SELECT public.t_refuse(format('SELECT public.take_back_booking(%L, ''Want another Pro'')', :'w'), 'your own job', 'takes own booking back');
SELECT public.t_as(:adm); SELECT public.record_payment(:'w', 50, 'upi', '930000000009');

-- ---------------------------------------------------------------------------
-- 6. Approval that ends after the job was given out
RESET ROLE; UPDATE public.society_pros SET status = 'suspended' WHERE pro_id = :'p2'; SET ROLE authenticated;
SELECT public.t_as(:u2); SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''on_the_way'')', :'w'), 'not approved any more', 'sets off without approval');
SELECT public.t_as(:adm); SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''on_the_way'')', :'w'), 'not approved any more', 'staff send an unapproved Pro');
RESET ROLE; UPDATE public.society_pros SET status = 'approved' WHERE pro_id = :'p2'; SET ROLE authenticated;
-- A new check stops new jobs until it is done, but not a visit already promised.
SELECT public.t_as(:adm); SELECT public.save_verification_item(NULL, 'Edge uniform check', 'Wears one', true, true, 200);
SELECT public.t_as(:cus); SELECT public.t_book(:'a', :'cat', NULL, 'Fuse box needs a look', 'normal', :'d'::date + 1, '10:00', NULL, 50, :'s1')->>'id' AS n \gset
SELECT public.t_as(:adm); SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'n', :'p2'), 'not approved by Edge One', 'given a job with a check missing');
SELECT public.save_verification_item('edge_uniform_check', 'Edge uniform check', 'Wears one', false, false, 200);
SELECT public.assign_booking(:'n', :'p2');

-- The society is switched off: visits its Pros hadn't started come back to our
-- team, unchanged, and nobody gets them without a decision (94 has the rest).
SELECT public.save_society(:'s1', 'Edge One', 'Edge', 'Pune', '411063', NULL, false);
SELECT public.t_assert((SELECT count(*) FROM public.bookings WHERE id IN (:'w', :'n') AND status = 'open' AND pro_id IS NULL AND society_id = :'s1') = 2, 'the bookings changed on their own');
SELECT public.t_assert((SELECT visit_payment_status FROM public.bookings WHERE id = :'w') = 'paid', 'money is kept');
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'n', :'p2'), 'has closed', 'approval from a closed society');
SELECT public.t_as(:sad); SELECT public.t_expect(format('SELECT public.society_overview(%L)', :'s1'), '42501', 'admin of a closed society');
SELECT public.t_as(:adm); SELECT public.save_society(:'s1', 'Edge One', 'Edge', 'Pune', '411063', NULL, true);

-- ---------------------------------------------------------------------------
-- 7. People who change
-- A new phone number has to be called again, and can't change mid-job.
SELECT public.t_as(:u1); SELECT public.t_refuse(format('SELECT public.save_pro_profile(''Edge 1'', ''+919893000021'', NULL, 5, ARRAY[%L]::uuid[], ''Edge'', ''411063'', NULL, NULL, 10, NULL, ''e1@upi'')', :'cat'), 'phone number', 'new phone in the middle of a job');
SELECT public.t_as(:u2);
SELECT public.save_pro_profile('Edge 2', '+919893000022', NULL, 5, ARRAY[:'cat']::uuid[], 'Edge', '411063', NULL, NULL, 10, NULL, 'e2@upi');
SELECT public.t_assert(NOT (public.my_societies()->>'cleared')::boolean AND public.my_societies()->'memberships'->0->>'status' = 'pending', 'new phone still counts as checked');
RESET ROLE;
SELECT public.t_assert((SELECT array_agg(i.label) FROM public.society_pros m, unnest(public.tt_missing_checks(m.id)) i(label) WHERE m.pro_id = :'p2') = ARRAY['Phone number'], 'only the phone is checked again');
SET ROLE authenticated;
-- An admin who is removed loses access at once; the Pros they approved stay approved.
SELECT public.t_as(:adm); SELECT public.set_society_admin(:'s1', 'sad@ae.test', false);
SELECT public.t_as(:sad);
SELECT public.t_expect(format('SELECT public.society_overview(%L)', :'s1'), '42501', 'removed admin opens the dashboard');
SELECT public.t_assert(jsonb_array_length(public.my_context()->'societies') = 0 AND (SELECT count(*) FROM storage.objects WHERE bucket_id = 'pro-documents') = 0, 'removed admin still reads photo IDs');
SELECT public.t_as(:u1); SELECT public.t_assert((public.my_societies()->>'cleared')::boolean, 'approval survives its admin');
-- A deactivated Pro who became a society admin can't come back as a Pro and approve themselves.
RESET ROLE;
INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ('93000000-0000-0000-0000-000000000009', 'back@ae.test', now());
INSERT INTO public.pros(user_id, full_name, phone, base_pincode, status) VALUES ('93000000-0000-0000-0000-000000000009', 'Comes Back', '+919893000039', '411063', 'deactivated');
INSERT INTO public.society_admins(user_id, society_id) VALUES ('93000000-0000-0000-0000-000000000009', :'s2');
SELECT public.t_refuse($q$UPDATE public.pros SET status = 'approved' WHERE user_id = '93000000-0000-0000-0000-000000000009'$q$, 'society admin', 'a society admin becomes a Pro again');

-- ---------------------------------------------------------------------------
-- 8. Booking numbers follow the day in India, whatever the server's clock says
BEGIN;
SET LOCAL timezone = 'America/Los_Angeles';
SELECT public.t_assert(public.tt_next_booking_reference() LIKE 'TT-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') || '-%', 'server time zone changes the number');
-- These two zones are always a day apart, so this is "before and after midnight".
CREATE OR REPLACE FUNCTION public.tt_tz() RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'Etc/GMT+12' $$;
DELETE FROM public.ref_counters WHERE scope = 'booking_day';
SELECT public.tt_next_booking_reference() AS before1 \gset
SELECT public.tt_next_booking_reference() AS before2 \gset
CREATE OR REPLACE FUNCTION public.tt_tz() RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'Pacific/Kiritimati' $$;
SELECT public.tt_next_booking_reference() AS after1 \gset
SELECT public.t_assert(right(:'before2', 2)::int = right(:'before1', 2)::int + 1 AND substr(:'after1', 4, 8) > substr(:'before2', 4, 8) AND right(:'after1', 3) = '-01', 'numbers start again after midnight: ' || :'before2' || ' ' || :'after1');
ROLLBACK;

-- ---------------------------------------------------------------------------
-- 9. Nothing that matters can be written past the functions
SELECT public.t_assert(NOT EXISTS (
  SELECT 1 FROM unnest(ARRAY['bookings', 'payments', 'payment_transactions', 'payment_receipts', 'refunds', 'gateway_orders', 'gateway_payments', 'gateway_refunds', 'visit_fees', 'visit_payments',
    'booking_fee_splits', 'booking_estimates', 'booking_status_history', 'booking_attachments', 'booking_arrival_codes', 'booking_completion_codes', 'booking_code_attempts', 'cancellation_requests',
    'pro_payouts', 'pros', 'pro_documents', 'society', 'society_admins', 'society_pros', 'society_pro_checks', 'society_pro_events', 'verification_items', 'reviews', 'audit_logs', 'visit_fee_config', 'booking_pro_exclusions', 'site_feedback']) t(name), unnest(ARRAY['anon', 'authenticated']) r(role), unnest(ARRAY['INSERT', 'UPDATE', 'DELETE']) k(kind)
  WHERE has_table_privilege(r.role, ('public.' || t.name)::regclass, k.kind) OR (k.kind <> 'DELETE' AND has_any_column_privilege(r.role, ('public.' || t.name)::regclass, k.kind))), 'a table can be written directly');
-- Staff settings can be written by the right staff only. For everyone else these change nothing.
SET ROLE authenticated;
CREATE FUNCTION pg_temp.tries(p_sql text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint; BEGIN EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; EXCEPTION WHEN insufficient_privilege THEN RETURN 0; END $$;
SELECT public.t_assert((SELECT sum(pg_temp.tries(q)) FROM (SELECT public.t_as(who)) x, unnest(ARRAY[
    'UPDATE public.app_settings SET business_upi_id = ''mine@upi''', 'UPDATE public.service_pricing SET amount = 1', 'UPDATE public.service_categories SET is_active = false',
    'INSERT INTO public.roles(key, name) VALUES (''mine'', ''Mine'')', 'UPDATE public.staff_members SET is_active = true',
    format('INSERT INTO public.staff_roles(user_id, role_id) SELECT %L, id FROM public.roles WHERE key = ''super_admin''', who),
    'INSERT INTO public.role_permissions(role_id, permission_key) SELECT id, ''staff.manage'' FROM public.roles WHERE key = ''support''']) q) = 0, 'somebody outside the team changes settings: ' || who)
FROM unnest(ARRAY[:cus, :u1, :sab]::uuid[]) who;
RESET ROLE;
UPDATE public.app_settings SET business_upi_id = NULL;
\echo '  audit edge cases: ok'
