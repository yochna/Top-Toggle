-- The seven business rules approved before launch: shares after a take-back,
-- closed societies, new checks, phone changes, staff and their own bookings,
-- alerts, and rating the last visit.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set adm '''10000000-0000-0000-0000-000000000001'''
\set own '''94000000-0000-0000-0000-000000000001'''
\set sad '''94000000-0000-0000-0000-000000000002'''
\set sab '''94000000-0000-0000-0000-000000000003'''
\set cus '''94000000-0000-0000-0000-000000000004'''
\set cu2 '''94000000-0000-0000-0000-000000000005'''
\set u1  '''94000000-0000-0000-0000-000000000006'''
\set u2  '''94000000-0000-0000-0000-000000000007'''
\set u3  '''94000000-0000-0000-0000-000000000008'''
\set fin '''94000000-0000-0000-0000-000000000009'''
INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x.id::uuid, x.mail, now() FROM (VALUES (:own, 'own@br.test'), (:sad, 'sad@br.test'), (:sab, 'sab@br.test'), (:cus, 'cus@br.test'), (:cu2, 'cu2@br.test'),
  (:u1, 'u1@br.test'), (:u2, 'u2@br.test'), (:u3, 'u3@br.test'), (:fin, 'fin@br.test')) x(id, mail);
INSERT INTO public.staff_members(user_id) VALUES (:own), (:fin);
INSERT INTO public.staff_roles(user_id, role_id) SELECT :own, id FROM public.roles WHERE key = 'super_admin';
INSERT INTO public.staff_roles(user_id, role_id) SELECT :fin, id FROM public.roles WHERE key = 'support';
INSERT INTO public.service_areas(pincode, area_name, city) VALUES ('411064', 'Rule', 'Pune'), ('411065', 'Far', 'Pune') ON CONFLICT DO NOTHING;
SELECT id AS cat FROM public.service_categories WHERE slug = 'plumber' \gset
UPDATE public.service_categories SET estimated_duration_minutes = 60, allow_emergency = true WHERE id = :'cat';
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 10) AS d \gset

CREATE FUNCTION pg_temp.pro(p_user uuid, p_phone text, p_pin text, p_society uuid, p_admin uuid, p_cat uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid; m uuid; d uuid;
BEGIN
  PERFORM public.t_as(p_user);
  v := public.save_pro_profile('Rule ' || right(p_phone, 1), p_phone, NULL, 5, ARRAY[p_cat], 'Rule', p_pin, NULL, NULL, 10, NULL, 'r' || right(p_phone, 1) || '@upi');
  INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('pro-documents', p_user || '/id.jpg', p_user, '{"mimetype":"image/jpeg","size":1000}');
  d := public.add_pro_document('id_proof', p_user || '/id.jpg'); PERFORM public.submit_pro_application(); m := public.apply_to_society(p_society);
  PERFORM public.t_as(p_admin);
  PERFORM public.review_pro_document(d, 'verified');
  PERFORM public.society_set_check(m, k, 'verified') FROM unnest(ARRAY['identity_document', 'photo_match', 'phone', 'address_society', 'experience', 'reference', 'skill']) k;
  PERFORM public.society_decide(m, 'approve');
  PERFORM public.t_as(p_user); PERFORM public.set_my_availability('available');
  RETURN v;
END $$;
-- Given to a Pro, paid, set off, and confirmed at the door.
CREATE FUNCTION pg_temp.arrive(p_booking uuid, p_pro uuid, p_staff uuid, p_ref text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.t_as(p_staff); PERFORM public.assign_booking(p_booking, p_pro);
  IF p_ref IS NOT NULL THEN PERFORM public.record_payment(p_booking, (SELECT visit_fee FROM public.bookings WHERE id = p_booking), 'upi', p_ref); END IF;
  PERFORM public.transition_booking(p_booking, 'on_the_way'); PERFORM public.office_confirm_arrival(p_booking, 'Customer confirmed by phone');
END $$;
CREATE FUNCTION pg_temp.member(p_pro uuid, p_society uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$ SELECT id FROM public.society_pros WHERE pro_id = p_pro AND society_id = p_society $$;
CREATE FUNCTION pg_temp.audits(p_action text, p_id uuid DEFAULT NULL) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT count(*) FROM public.audit_logs WHERE action = p_action AND (p_id IS NULL OR entity_id::text = p_id::text) $$;
GRANT EXECUTE ON FUNCTION pg_temp.pro(uuid, text, text, uuid, uuid, uuid), pg_temp.arrive(uuid, uuid, uuid, text), pg_temp.member(uuid, uuid), pg_temp.audits(text, uuid) TO authenticated;
SET ROLE authenticated;
SELECT public.t_as(:adm);
SELECT public.save_society(NULL, 'Rule One', 'Rule', 'Pune', '411064', NULL, true) AS s1 \gset
SELECT public.save_society(NULL, 'Rule Two', 'Rule', 'Pune', '411064', NULL, true) AS s2 \gset
SELECT public.set_society_admin(:'s1', 'sad@br.test', true); SELECT public.set_society_admin(:'s2', 'sab@br.test', true);
SELECT pg_temp.pro(:u1, '+919894000001', '411064', :'s1', :sad, :'cat') AS p1 \gset
SELECT pg_temp.pro(:u2, '+919894000002', '411064', :'s1', :sad, :'cat') AS p2 \gset
SELECT pg_temp.pro(:u3, '+919894000003', '411065', :'s2', :sab, :'cat') AS p3 \gset
SELECT public.t_as(:cus);
SELECT public.save_address(NULL, 'Home', 'Ria', '+919894000011', '', NULL, NULL, 'Rule', 'Pune', 'MH', '411064', NULL, NULL, 'none', true, '7', 'Rule One', :'s1') AS a \gset
SELECT public.t_as(:cu2);
SELECT public.save_address(NULL, 'Home', 'Ron', '+919894000012', '', NULL, NULL, 'Rule', 'Pune', 'MH', '411064', NULL, NULL, 'none', true, '8', 'Rule One', :'s1') AS a2 \gset

-- ---------------------------------------------------------------------------
-- 1. Taken back after the Pro came
SELECT public.t_as(:cus);
SELECT public.t_book(:'a', :'cat', NULL, 'Tap will not close', 'normal', :'d', '10:00', NULL, 50, :'s1')->>'id' AS b \gset
SELECT pg_temp.arrive(:'b', :'p1', :adm, '940000000001');
SELECT public.t_as(:adm); SELECT public.take_back_booking(:'b', 'Wrong tools, had to leave');
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.booking_status_history WHERE booking_id = :'b' AND event = 'release_reason' AND note LIKE '%Wrong tools%keeps the share%'), 'reason and share are not written down');
SELECT public.t_assert((SELECT (details->>'keeps_visit_share')::boolean AND details->>'reason' = 'Wrong tools, had to leave' FROM public.audit_logs WHERE action = 'booking.taken_back' AND entity_id::text = :'b'), 'audit says what happened');
SELECT public.t_as(:u1);
SELECT public.t_assert((public.my_payouts()->>'owed')::numeric = 30, 'the first Pro lost the share they earned');
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.notifications WHERE event = 'booking.unassigned' AND body LIKE '%keep your share%'), 'the first Pro is not told');
-- The second Pro comes on the same charge.
SELECT pg_temp.arrive(:'b', :'p2', :adm, NULL);
SELECT public.t_as(:adm);
SELECT public.t_assert((SELECT amount_paid = 50 FROM public.payments WHERE booking_id = :'b') AND (SELECT count(*) = 1 FROM public.payment_transactions t JOIN public.payments p ON p.id = t.payment_id WHERE p.booking_id = :'b'), 'the customer is charged once');
SELECT x->>'id' AS sh FROM jsonb_array_elements(public.extra_shares()) x WHERE x->>'booking_id' = :'b' \gset
SELECT public.t_assert((SELECT (x->>'amount')::numeric = 30 AND x->>'reason' LIKE '%Wrong tools%' FROM jsonb_array_elements(public.extra_shares()) x WHERE x->>'id' = :'sh'), 'what finance needs to decide');
SELECT public.t_as(:u2);
SELECT public.t_assert((public.my_payouts()->>'owed')::numeric = 0 AND (public.my_payouts()->>'checking')::numeric = 30, 'paid before anybody decided');
SELECT public.t_expect(format('SELECT public.decide_extra_share(%L, true)', :'sh'), '42501', 'the Pro approves it');
SELECT public.t_expect(format('UPDATE public.extra_visit_shares SET status = ''approved'' WHERE id = %L', :'sh'), '42501', 'the Pro writes it');
SELECT public.t_as(:cus); SELECT public.t_assert((SELECT count(*) FROM public.extra_visit_shares) = 0, 'the customer sees the split');
SELECT public.t_as(:u1); SELECT public.t_assert((SELECT count(*) FROM public.extra_visit_shares) = 0, 'the first Pro sees the other''s share');
SELECT public.t_as(:fin); SELECT public.t_expect(format('SELECT public.decide_extra_share(%L, true)', :'sh'), '42501', 'support decides on money');
SELECT public.t_as(:adm);
SELECT public.t_refuse(format('SELECT public.decide_extra_share(%L, false)', :'sh'), 'Say why', 'declined without a reason');
SELECT public.visit_fee_totals() AS before \gset
SELECT public.decide_extra_share(:'sh', true);
SELECT public.t_refuse(format('SELECT public.decide_extra_share(%L, true)', :'sh'), 'already been decided', 'approved twice');
SELECT public.t_assert((public.visit_fee_totals()->>'platform')::numeric = (:'before'::jsonb->>'platform')::numeric - 30 AND (public.visit_fee_totals()->>'pros')::numeric = (:'before'::jsonb->>'pros')::numeric + 30, 'the second share comes out of ours');
SELECT public.t_refuse(format('SELECT public.record_pro_payout(%L, 60, ''PAY940000001'')', :'p2'), 'You owe this Pro ₹30', 'paid twice the share');
SELECT public.record_pro_payout(:'p2', 30, 'PAY940000002');
SELECT public.t_refuse(format('SELECT public.record_pro_payout(%L, 30, ''PAY940000003'')', :'p2'), 'You owe this Pro ₹0', 'the same share again');
-- The same Pro back again, and never two shares for one Pro.
SELECT public.take_back_booking(:'b', 'Had an accident on site'); RESET ROLE; DELETE FROM public.booking_pro_exclusions WHERE booking_id = :'b'; SET ROLE authenticated;
SELECT pg_temp.arrive(:'b', :'p2', :adm, NULL);
RESET ROLE;
SELECT public.t_assert((SELECT count(*) FROM public.extra_visit_shares WHERE booking_id = :'b') = 1 AND (SELECT count(*) FROM public.visit_fees WHERE booking_id = :'b') = 1, 'one booking, two Pros, two shares');
-- If the first visit turns out to be false, the second Pro still has one share, not two.
UPDATE public.visit_fees SET status = 'waived', resolved_at = now() WHERE booking_id = :'b';
INSERT INTO public.visit_fees(booking_id, pro_id, amount_paise, platform_paise, pro_paise, status, confirmed_at, confirm_method) VALUES (:'b', :'p2', 5000, 2000, 3000, 'confirmed', now(), 'staff');
SELECT public.t_assert((public.tt_pro_payable(:'p2')).earned = 3000, 'ordinary and extra share for the same visit');
SET ROLE authenticated; SELECT public.t_as(:adm); SELECT public.transition_booking(:'b', 'cancelled', 'Customer gave up');
-- A Pro who only set off earned nothing.
SELECT public.t_as(:cus);
SELECT public.t_book(:'a', :'cat', NULL, 'Sink is blocked again', 'normal', :'d', '12:00', NULL, 50, :'s1')->>'id' AS b2 \gset
SELECT public.t_as(:adm); SELECT public.assign_booking(:'b2', :'p1'); SELECT public.record_payment(:'b2', 50, 'upi', '940000000002'); SELECT public.transition_booking(:'b2', 'on_the_way');
SELECT public.take_back_booking(:'b2', 'Never answered the phone');
SELECT public.t_assert(NOT (SELECT (details->>'keeps_visit_share')::boolean FROM public.audit_logs WHERE action = 'booking.taken_back' AND entity_id::text = :'b2'), 'a share without a visit');
SELECT pg_temp.arrive(:'b2', :'p2', :adm, NULL);
SELECT public.t_as(:adm); SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.extra_shares()) x WHERE x->>'booking_id' = :'b2'), 'an ordinary first visit asks for a decision');
SELECT public.transition_booking(:'b2', 'cancelled', 'Customer moved out');

-- ---------------------------------------------------------------------------
-- 3. New checks (before 2, which closes the society)
SELECT public.t_as(:cus);
SELECT public.t_book(:'a', :'cat', NULL, 'Shower head is loose', 'normal', :'d', '14:00', NULL, 50, :'s1')->>'id' AS c1 \gset
SELECT public.t_as(:cu2);
SELECT public.t_book(:'a2', :'cat', NULL, 'Flush keeps running', 'normal', :'d', '14:00', NULL, 50, :'s1')->>'id' AS c2 \gset
SELECT public.t_as(:adm); SELECT public.assign_booking(:'c1', :'p1'); SELECT public.record_payment(:'c1', 50, 'upi', '940000000003');
SELECT public.save_verification_item(NULL, 'Rule uniform', 'Wears one', true, true, 300, false);
SELECT public.t_assert((SELECT status = 'assigned' AND pro_id = :'p1' FROM public.bookings WHERE id = :'c1'), 'an accepted job was cancelled by a new check');
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'c2', :'p2'), 'not approved by', 'new job with the check open');
SELECT public.t_assert((SELECT details->'visits_going_on' ? (SELECT reference FROM public.bookings WHERE id = :'c1') AND (details->>'pros_paused')::int >= 2 FROM public.audit_logs WHERE action = 'verification_item.saved' ORDER BY id DESC LIMIT 1), 'the decision is not logged');
-- Now it is about safety: the visit waits, but isn't cancelled.
SELECT public.save_verification_item('rule_uniform', 'Rule uniform', 'Wears one', true, true, 300, true);
SELECT public.t_as(:u1); SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''on_the_way'')', :'c1'), 'safety check', 'sets off with a safety check open');
SELECT public.t_as(:adm); SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''on_the_way'')', :'c1'), 'safety check', 'staff send them anyway');
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = :'c1') = 'assigned', 'held, not cancelled');
RESET ROLE; SELECT public.t_assert(EXISTS (SELECT 1 FROM public.notifications WHERE event = 'verification.visits_held' AND user_id = :own), 'nobody hears about held visits'); SET ROLE authenticated;
SELECT public.t_as(:sad); SELECT public.society_set_check(pg_temp.member(:'p1', :'s1'), 'rule_uniform', 'verified');
SELECT public.t_as(:u1); SELECT public.transition_booking(:'c1', 'on_the_way');
SELECT public.t_as(:adm); SELECT public.save_verification_item('rule_uniform', 'Rule uniform', 'Wears one', false, false, 300, false);
-- Suspending works at once, even in the middle of a job.
SELECT public.t_as(:cu2); SELECT public.t_expect(format('SELECT public.review_pro(%L, ''suspend'', ''Bad'')', :'p1'), '42501', 'customer suspends');
SELECT public.t_as(:adm); SELECT public.review_pro(:'p1', 'suspend', 'Threatened a customer');
SELECT public.t_assert((SELECT status = 'open' AND pro_id IS NULL AND visit_payment_status = 'paid' FROM public.bookings WHERE id = :'c1') AND (SELECT status FROM public.pros WHERE id = :'p1') = 'suspended', 'suspended Pro keeps the job');
SELECT public.t_assert(pg_temp.audits('pro.suspend', :'p1') = 1 AND pg_temp.audits('booking.taken_back', :'c1') = 1, 'suspension is logged');
SELECT public.review_pro(:'p1', 'reinstate', 'Cleared after a talk');
-- A check repeated by the society: no new jobs, promised ones go on. A failed one: they go to somebody else.
SELECT public.assign_booking(:'c2', :'p2'); SELECT public.record_payment(:'c2', 50, 'upi', '940000000004');
SELECT public.t_as(:sad); SELECT public.society_set_check(pg_temp.member(:'p2', :'s1'), 'experience', 'pending', 'Reference moved');
SELECT public.t_as(:adm); SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'c1', :'p2'), 'not approved by', 'new job while being checked again');
RESET ROLE; SELECT public.t_assert(public.tt_visit_concern(:'p2', :'s1') IS NULL AND (SELECT status FROM public.bookings WHERE id = :'c2') = 'assigned', 'a repeated check stops a promised visit'); SET ROLE authenticated;
SELECT public.t_as(:sad); SELECT public.society_set_check(pg_temp.member(:'p2', :'s1'), 'experience', 'verified'); SELECT public.society_decide(pg_temp.member(:'p2', :'s1'), 'approve');
SELECT public.society_set_check(pg_temp.member(:'p2', :'s1'), 'reference', 'rejected', 'Reference says theft');
SELECT public.t_as(:adm); SELECT public.t_assert((SELECT status = 'open' AND pro_id IS NULL FROM public.bookings WHERE id = :'c2'), 'a failed check keeps the visit');
SELECT public.t_assert(pg_temp.audits('verification.decision', pg_temp.member(:'p2', :'s1')) = 2, 'both decisions are logged');
SELECT public.t_as(:sad); SELECT public.society_set_check(pg_temp.member(:'p2', :'s1'), 'reference', 'verified'); SELECT public.society_decide(pg_temp.member(:'p2', :'s1'), 'approve');

-- ---------------------------------------------------------------------------
-- 4. Phone numbers
SELECT public.t_as(:u2);
SELECT public.t_refuse('SELECT public.request_phone_change(''+919894000022'', ''Lost my SIM today'')', 'no job right now', 'asks without a job');

RESET ROLE; DELETE FROM public.booking_pro_exclusions WHERE booking_id IN (:'c1', :'c2'); SET ROLE authenticated;
SELECT public.t_as(:adm); SELECT public.assign_booking(:'c2', :'p2');
SELECT public.t_as(:u2);
SELECT public.t_refuse(format('SELECT public.save_pro_profile(''Rule 2'', ''+919894000022'', NULL, 5, ARRAY[%L]::uuid[], ''Rule'', ''411064'', NULL, NULL, 10, NULL, ''r2@upi'')', :'cat'), 'phone number can''t change', 'changes it in the middle of a job');
SELECT public.t_expect('UPDATE public.pros SET phone = ''+919894000022''', '42501', 'writes it directly');
SELECT public.request_phone_change('+919894000022', 'Lost my SIM today');
SELECT public.t_refuse('SELECT public.request_phone_change(''+919894000023'', ''Another one now'')', 'already asked', 'asks twice');
SELECT id AS ph FROM public.pro_phone_changes \gset
SELECT public.t_expect(format('SELECT public.decide_phone_change(%L, true, ''It is really me, yes'')', :'ph'), '42501', 'approves their own');
SELECT public.t_as(:u1); SELECT public.t_assert((SELECT count(*) FROM public.pro_phone_changes) = 0, 'another Pro reads the request');
SELECT public.t_as(:sad); SELECT public.t_expect(format('SELECT public.decide_phone_change(%L, true, ''I know this person'')', :'ph'), '42501', 'society admin decides');
SELECT public.t_as(:adm);
SELECT public.t_refuse(format('SELECT public.decide_phone_change(%L, true, ''ok'')', :'ph'), 'how you checked', 'approved without a check');
SELECT public.decide_phone_change(:'ph', true, 'Video call, showed the photo ID');
SELECT public.t_refuse(format('SELECT public.decide_phone_change(%L, true, ''Video call, showed ID'')', :'ph'), 'already been decided', 'decided twice');
SELECT public.t_assert((SELECT phone FROM public.pros WHERE id = :'p2') = '+919894000022' AND pg_temp.audits('pro.phone_change_approved', :'p2') = 1, 'changed and logged');
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'c1', :'p2'), 'not approved by', 'new job before the society called the new number');
SELECT public.t_as(:cu2); SELECT public.t_assert(EXISTS (SELECT 1 FROM public.notifications WHERE event = 'booking.pro_phone' AND entity_id = :'c2'), 'the customer is not told');
SELECT public.t_as(:u2); SELECT public.transition_booking(:'c2', 'on_the_way');
SELECT public.t_as(:adm); SELECT public.t_assert(pg_temp.audits('verification.promised_visit_allowed', :'c2') = 1, 'the promised visit is not logged');
SELECT public.t_as(:sad); SELECT public.society_set_check(pg_temp.member(:'p2', :'s1'), 'phone', 'verified'); SELECT public.society_decide(pg_temp.member(:'p2', :'s1'), 'approve');

-- ---------------------------------------------------------------------------
-- 2. The society closes: c1 waits for a Pro, c2 is under way, c3 is promised
SELECT public.t_as(:cus); SELECT public.t_book(:'a', :'cat', NULL, 'Boiler pipe drips', 'normal', :'d', '16:00', NULL, 50, :'s1')->>'id' AS c3 \gset
SELECT public.t_as(:adm); SELECT public.assign_booking(:'c3', :'p1'); SELECT public.record_payment(:'c3', 50, 'upi', '940000000005');
SELECT md5(jsonb_build_object('a', address, 'd', description, 's', preferred_start, 'f', visit_fee, 'r', reference, 'c', customer_id)::text) AS was FROM public.bookings WHERE id = :'c3' \gset
SELECT public.save_society(:'s1', 'Rule One', 'Rule', 'Pune', '411064', NULL, false);
SELECT public.t_assert((SELECT count(*) FROM public.bookings WHERE id IN (:'c1', :'c3') AND status = 'open' AND pro_id IS NULL AND society_id = :'s1') = 2, 'waiting, still for the same society');
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = :'c2') = 'on_the_way', 'work under way goes on');
SELECT public.t_assert(pg_temp.audits('booking.society_closed', :'c1') = 1 AND pg_temp.audits('booking.society_closed', :'c3') = 1, 'closing is logged');
RESET ROLE;
SELECT public.t_assert((SELECT count(*) FROM public.notifications WHERE user_id = :own AND event = 'booking.society_closed' AND entity_id IN (:'c1', :'c3')) = 2 AND EXISTS (SELECT 1 FROM public.notifications WHERE user_id = :own AND event = 'society.closed_with_jobs'), 'our team is told, once for each');
SELECT public.t_assert((SELECT count(*) FROM public.notifications WHERE user_id = :cus AND ((event = 'booking.society_closed' AND entity_id = :'c1') OR (event = 'booking.released' AND entity_id = :'c3' ))) = 2, 'the customer is told');
SET ROLE authenticated; SELECT public.t_as(:adm);
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'c3', :'p3'), 'has closed', 'moved to another society without a decision');
SELECT public.t_refuse(format('SELECT public.approve_society_change(%L, ''ok'')', :'c3'), 'Say why', 'approved without a reason');
SELECT public.t_as(:cus); SELECT public.t_expect(format('SELECT public.approve_society_change(%L, ''Fine by me'')', :'c3'), '42501', 'customer approves');
SELECT public.t_as(:sab); SELECT public.t_expect(format('SELECT public.approve_society_change(%L, ''We take it'')', :'c3'), '42501', 'the other society approves');
SELECT public.t_as(:adm); SELECT public.approve_society_change(:'c3', 'Rule Two is next door');
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'c3', :'p3'), 'this customer''s area', 'a Pro who does not serve the area');
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'c3', :'p1'), 'not approved by', 'a Pro of the closed society');
SELECT public.t_assert((SELECT original_society_id = :'s1' AND md5(jsonb_build_object('a', address, 'd', description, 's', preferred_start, 'f', visit_fee, 'r', reference, 'c', customer_id)::text) = :'was' AND visit_payment_status = 'paid' FROM public.bookings WHERE id = :'c3'), 'the booking is as the customer made it');
SELECT public.t_as(:u3); SELECT public.save_pro_profile('Rule 3', '+919894000003', NULL, 5, ARRAY[:'cat']::uuid[], 'Rule', '411065', NULL, NULL, 10, ARRAY['411064'], 'r3@upi');
SELECT public.t_as(:adm); SELECT public.assign_booking(:'c3', :'p3');
SELECT public.t_assert(pg_temp.audits('booking.society_change_approved', :'c3') = 1, 'the decision is logged');
SELECT public.t_as(:cus); SELECT public.t_assert(EXISTS (SELECT 1 FROM public.notifications WHERE event = 'booking.society_changed' AND entity_id = :'c3') AND NOT EXISTS (SELECT 1 FROM public.booking_status_history WHERE booking_id = :'c3' AND note LIKE '%next door%'), 'customer told; internal reason hidden');
SELECT public.t_as(:adm); SELECT public.save_society(:'s1', 'Rule One', 'Rule', 'Pune', '411064', NULL, true);

-- ---------------------------------------------------------------------------
-- 5. Staff can't decide anything on a booking of their own. :own is a super admin.
SELECT public.t_as(:own);
SELECT public.save_address(NULL, 'Home', 'Owner', '+919894000013', '', NULL, NULL, 'Rule', 'Pune', 'MH', '411064', NULL, NULL, 'none', true, '9', 'Rule One', :'s1') AS a3 \gset
SELECT public.t_book(:'a3', :'cat', NULL, 'Geyser does not heat', 'normal', :'d'::date + 1, '10:00', NULL, 50, :'s1')->>'id' AS w \gset
SELECT public.t_refuse(format(q, :'w'), 'your own job', 'own waiting booking: ' || q) FROM unnest(ARRAY['SELECT public.assign_booking(%L, gen_random_uuid())', 'SELECT public.reject_booking(%L, ''No thanks at all'')']) q WHERE q NOT LIKE '%gen_random%';
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'w', :'p1'), 'your own job', 'approves own');
SELECT public.start_booking_review(:'w'); SELECT public.t_assert((SELECT review_started_at IS NULL FROM public.bookings WHERE id = :'w'), 'reviews own');
SELECT public.t_as(:adm); SELECT public.assign_booking(:'w', :'p1');
SELECT public.t_as(:own);
SELECT public.t_refuse(format(q, :'w'), 'your own job', 'own unpaid job: ' || q) FROM unnest(ARRAY['SELECT public.record_payment(%L, 50, ''upi'', ''940000000007'')', 'SELECT public.waive_visit_charge(%L, ''Free for me'')']) q;
SELECT public.submit_visit_payment(:'w', '940000000006');
SELECT id AS vp FROM public.visit_payments WHERE booking_id = :'w' \gset
SELECT public.t_refuse(format('SELECT public.review_visit_payment(%L, true)', :'vp'), 'your own job', 'confirms own payment');
SELECT public.t_as(:adm); SELECT public.review_visit_payment(:'vp', true); SELECT public.transition_booking(:'w', 'on_the_way');
SELECT t.id AS tx FROM public.payment_transactions t JOIN public.payments p ON p.id = t.payment_id WHERE p.booking_id = :'w' \gset
SELECT public.t_as(:own);
SELECT public.t_refuse(format(q, :'w'), 'your own job', 'own job on the way: ' || q) FROM unnest(ARRAY['SELECT public.office_confirm_arrival(%L, ''I saw them come'')', 'SELECT public.take_back_booking(%L, ''Want another one'')',
  'SELECT public.set_amount_payable(%L, 500, ''More to pay'')', 'SELECT public.set_amount_payable(%L, 50, ''Less to pay'')', 'SELECT public.record_refund(%L, 50, ''My money back'', ''REF940001'')',
  'SELECT public.keep_visit_charge(%L, ''Keep it as is'')', 'SELECT public.approve_society_change(%L, ''Because I say so'')']) q;
SELECT public.t_refuse(format('SELECT public.void_payment(%L, ''Wrong one'')', :'tx'), 'your own job', 'voids own payment');
SELECT public.t_expect(format('SELECT public.request_gateway_refund(%L, 50, ''Back please'')', :'tx'), 'P0001', 'refunds own online payment');
SELECT public.request_cancellation(:'w', 'Changed my mind today');
SELECT public.t_refuse(format('SELECT public.decide_cancellation(%L, true, ''Fine by me'', true)', (SELECT id FROM public.cancellation_requests WHERE booking_id = :'w')), 'your own job', 'accepts own cancellation');
SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''cancelled'', ''Changed my mind'')', :'w'), 'cancellation request', 'cancels own as staff');
SELECT public.t_as(:adm); SELECT public.office_confirm_arrival(:'w', 'Owner confirmed by phone');
SELECT id AS vf FROM public.visit_fees WHERE booking_id = :'w' \gset
SELECT public.t_as(:own);
SELECT public.t_refuse(format('SELECT public.resolve_visit_fee(%L, %L, ''My decision'')', :'vf', x), 'your own job', 'settles own visit charge: ' || x) FROM unnest(ARRAY['confirm', 'waive', 'refund']) x;
SELECT public.t_refuse(format('SELECT public.submit_estimate(%L, ''Cheap for me'', ''[{"kind":"labour","description":"Work","quantity":1,"unit_price":1}]'')', :'w'), 'your own job', 'prices own work');
SELECT public.t_as(:adm); SELECT public.transition_booking(:'w', 'in_progress');
SELECT public.t_as(:own); INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('booking-media', :'w' || '/mine.jpg', :own, '{"mimetype":"image/jpeg","size":1000}');
SELECT public.t_refuse(format('SELECT public.add_booking_attachments(%L, ''after'', ARRAY[%L])', :'w', :'w' || '/mine.jpg'), 'Only the Pro', 'adds the proof of work for own job');
SELECT public.t_as(:u1); INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('booking-media', :'w' || '/done.jpg', :u1, '{"mimetype":"image/jpeg","size":1000}');
SELECT public.add_booking_attachments(:'w', 'after', ARRAY[:'w' || '/done.jpg']); SELECT public.transition_booking(:'w', 'work_completed');
SELECT public.t_as(:own); SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''closed'', ''Checked with myself'')', :'w'), 'completion code', 'closes own job as staff');
SELECT public.t_as(:adm); SELECT public.transition_booking(:'w', 'closed', 'Owner confirmed by phone');
SELECT public.t_as(:own); SELECT public.submit_review(:'w', 2, 'Still not hot enough');
SELECT id AS rv FROM public.reviews WHERE booking_id = :'w' \gset
SELECT public.t_refuse(format('SELECT public.handle_review(%L, ''Sorted with myself'')', :'rv'), 'your own job', 'handles own rating');
RESET ROLE;
INSERT INTO public.complaints(reference, customer_id, booking_id, subject, description) SELECT 'CMP-BR-1', :own, :'w', 'Cold', 'Still cold water' RETURNING id AS cp \gset
SET ROLE authenticated; SELECT public.t_as(:own);
SELECT public.t_refuse(format('SELECT public.create_revisit(%L, %L, ''12:00'')', :'cp', :'d'), 'your own job', 'gives own free revisit');
SELECT public.t_expect(format('SELECT public.update_complaint(%L, ''resolved'', ''Done'')', :'cp'), 'P0001', 'resolves own complaint as staff');
-- Nothing on the money tables can be written directly, by anybody signed in.
SELECT public.t_expect(format('UPDATE public.%I SET id = id', t), '42501', 'writes ' || t) FROM unnest(ARRAY['payments', 'payment_transactions', 'refunds', 'visit_fees', 'visit_payments', 'pro_payouts', 'extra_visit_shares', 'cancellation_requests', 'pro_phone_changes', 'bookings', 'reviews']) t;

-- ---------------------------------------------------------------------------
-- 7. The last visit has to be rated, but asking for help always works
SELECT public.t_as(:cu2);
SELECT public.t_as(:adm); SELECT public.office_confirm_arrival(:'c2', 'Customer confirmed by phone'); SELECT public.transition_booking(:'c2', 'in_progress');
SELECT public.t_as(:u2); INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('booking-media', :'c2' || '/done.jpg', :u2, '{"mimetype":"image/jpeg","size":1000}');
SELECT public.add_booking_attachments(:'c2', 'after', ARRAY[:'c2' || '/done.jpg']); SELECT public.transition_booking(:'c2', 'work_completed');
-- This one is made while the first is still open, so it never waits for a rating.
SELECT public.t_as(:cu2); SELECT public.t_book(:'a2', :'cat', NULL, 'Hose is leaking too', 'normal', :'d'::date + 2, '10:00', NULL, 50, :'s1')->>'id' AS early \gset
SELECT public.t_as(:adm); SELECT public.transition_booking(:'c2', 'closed', 'Customer confirmed by phone');
RESET ROLE; UPDATE public.bookings SET closed_at = now() - interval '1 minute' WHERE id = :'c2'; UPDATE public.bookings SET created_at = now() - interval '2 minutes' WHERE id = :'early'; SET ROLE authenticated;
SELECT public.t_as(:cu2);
SELECT public.t_assert(public.rating_due()->>'id' = :'c2', 'the page knows what to rate');
SELECT public.t_book(:'a2', :'cat', NULL, 'Water everywhere now', 'emergency', NULL, NULL, NULL, 150, :'s1')->>'id' AS u \gset
SELECT public.t_assert(public.rating_due(:'u')->>'id' = :'c2' AND public.rating_due(:'early') IS NULL, 'only bookings made after the visit wait');
SELECT public.t_as(:cus); SELECT public.t_assert(public.rating_due(:'u') IS NULL, 'another customer reads it');
SELECT public.t_as(:adm); SELECT public.t_assert(public.rating_due(:'u')->>'id' = :'c2', 'staff can see why it waits');
SELECT public.assign_booking(:'u', :'p2');
SELECT public.t_as(:cu2);
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.notifications WHERE event = 'booking.assigned' AND entity_id = :'u' AND title LIKE '%Rate your last visit%'), 'the customer is told what to do');
SELECT public.t_refuse(format('SELECT public.submit_visit_payment(%L, ''940000000008'')', :'u'), 'has to be rated', 'pays before rating');
RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SET ROLE service_role;
SELECT public.t_refuse(format('SELECT public.tt_gateway_prepare_order(%L, %L, ''test'')', :cu2, :'u'), 'has to be rated', 'pays online before rating');
RESET ROLE; SET ROLE authenticated;
SELECT public.t_as(:adm); SELECT public.waive_visit_charge(:'u', 'Goodwill');
SELECT public.t_as(:u2); SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''on_the_way'')', :'u'), 'has to be rated', 'sent out before rating');
SELECT public.t_as(:cu2);
SELECT public.t_refuse(format('SELECT public.submit_review(%L, 2)', :'c2'), 'what went wrong', 'low rating without a word');
SELECT public.submit_review(:'c2', 5);
SELECT public.t_assert(public.rating_due() IS NULL AND public.rating_due(:'u') IS NULL, 'done');
SELECT public.t_as(:u2); SELECT public.transition_booking(:'u', 'on_the_way');

-- ---------------------------------------------------------------------------
-- 6. Alerts: one for each kind, at the set times, never twice
RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.tt_sweep_jobs() \g /dev/null
UPDATE public.bookings SET preferred_start = now() - interval '90 minutes', preferred_end = now() - interval '20 minutes' WHERE id = :'u';
SELECT public.t_assert((public.tt_sweep_jobs()->>'stuck')::int = 0, '20 minutes late, and the limit is 30');
UPDATE public.app_settings SET late_alert_minutes = 15;
SELECT public.t_assert((public.tt_sweep_jobs()->>'stuck')::int = 1, 'the new limit is used');
SELECT public.t_assert((public.tt_sweep_jobs()->>'stuck')::int = 0, 'told twice');
SET ROLE authenticated; SELECT public.t_as(:adm); SELECT public.office_confirm_arrival(:'u', 'Customer confirmed by phone'); RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.t_assert((public.tt_sweep_jobs()->>'stuck')::int = 0, 'just arrived, not overdue');
-- History can't be edited, so the limits move instead: 60 minutes of work and 15 more.
UPDATE public.app_settings SET overrun_alert_minutes = 15;
SELECT public.t_assert((public.tt_sweep_jobs()->>'stuck')::int = 0, 'not yet');
UPDATE public.service_categories SET estimated_duration_minutes = 15 WHERE id = :'cat';
UPDATE public.app_settings SET late_alert_minutes = 30;
SET session_replication_role = replica; UPDATE public.booking_status_history SET created_at = now() - interval '45 minutes' WHERE booking_id = :'u' AND to_status = 'arrived'; SET session_replication_role = DEFAULT;
SELECT public.t_assert((public.tt_sweep_jobs()->>'stuck')::int = 1, 'work over its time');
SELECT public.t_assert((SELECT count(*) FROM public.notifications WHERE event = 'job.overrun' AND entity_id = :'u' AND user_id = :own) = 1, 'our team hears it once');
SELECT public.t_assert((public.tt_sweep_jobs()->>'stuck')::int = 0, 'overrun told twice');
UPDATE public.service_categories SET estimated_duration_minutes = 60 WHERE id = :'cat';
-- Money
SET ROLE authenticated; SELECT public.t_as(:adm); SELECT public.assign_booking(:'early', :'p1'); RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.t_assert((public.tt_sweep_jobs()->>'payments')::int = 0, 'unpaid for a second');
UPDATE public.bookings SET claimed_at = now() - interval '61 minutes' WHERE id = :'early';
SELECT public.t_assert((public.tt_sweep_jobs()->>'payments')::int = 1 AND (public.tt_sweep_jobs()->>'payments')::int = 0, 'unpaid too long, told once');
SELECT public.t_assert((SELECT count(*) FROM public.notifications WHERE event = 'visit_payment.reminder' AND user_id = :cu2 AND entity_id = :'early') = 1, 'the customer is reminded once');
SET ROLE authenticated; SELECT public.t_as(:cu2); SELECT public.submit_visit_payment(:'early', '940000000009'); RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);
UPDATE public.visit_payments SET submitted_at = now() - interval '61 minutes' WHERE booking_id = :'early';
SELECT public.t_assert((public.tt_sweep_jobs()->>'payments')::int = 1 AND (public.tt_sweep_jobs()->>'payments')::int = 0, 'unchecked too long, told once');
UPDATE public.app_settings SET payment_alert_minutes = 600; UPDATE public.bookings SET claimed_at = now() - interval '2 hours' WHERE id = :'early';
SELECT public.t_assert((public.tt_sweep_jobs()->>'payments')::int = 0, 'the longer limit is used');
UPDATE public.app_settings SET payment_alert_minutes = 60, overrun_alert_minutes = 120;
SELECT public.t_assert((SELECT visit_payment_status FROM public.bookings WHERE id = :'c1') = 'paid', 'setup');
SET ROLE authenticated; SELECT public.t_as(:adm); SELECT public.reject_booking(:'c1', 'Nobody can come'); RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);
UPDATE public.bookings SET cancelled_at = now() - interval '25 hours' WHERE id = :'c1';
SELECT public.t_assert((public.tt_sweep_jobs()->>'payments')::int = 1 AND (public.tt_sweep_jobs()->>'payments')::int = 0, 'refund not sent, told once');
-- Impossible combinations
SELECT public.t_assert((public.tt_sweep_jobs()->>'invalid')::int = 0, 'healthy bookings raise nothing');
SET session_replication_role = replica;
UPDATE public.visit_payments SET status = 'rejected', decided_at = now() WHERE booking_id = :'early'; UPDATE public.bookings SET updated_at = now() - interval '10 minutes' WHERE id = :'early';
SET session_replication_role = DEFAULT;
SELECT public.t_assert((public.tt_sweep_jobs()->>'invalid')::int = 1 AND (public.tt_sweep_jobs()->>'invalid')::int = 0, 'a payment check with nothing to check, told once');
SELECT public.t_assert((SELECT body FROM public.notifications WHERE event = 'job.invalid_state' AND entity_id = :'early' LIMIT 1) LIKE '%no payment to check%', 'and says what is wrong');
-- Limits belong to staff with the right, and have bounds.
SET ROLE authenticated;
SELECT public.t_as(:cu2); WITH u AS (UPDATE public.app_settings SET late_alert_minutes = 1000 RETURNING 1) SELECT public.t_assert((SELECT count(*) FROM u) = 0, 'a customer changes the limits');
SELECT public.t_as(:adm); SELECT public.t_expect('UPDATE public.app_settings SET late_alert_minutes = 0', '23514', 'no limit at all');
RESET ROLE;
