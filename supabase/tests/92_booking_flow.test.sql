-- The new flow end to end: society approval, request, approval, UPI visit
-- charge, arrival code, estimate, completion code and photos, rating, payouts.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set adm  '''10000000-0000-0000-0000-000000000001'''
\set sa1  '''92000000-0000-0000-0000-000000000001'''
\set sa2  '''92000000-0000-0000-0000-000000000002'''
\set cus  '''92000000-0000-0000-0000-000000000003'''
\set cu2  '''92000000-0000-0000-0000-000000000004'''
\set pr1  '''92000000-0000-0000-0000-000000000005'''
\set pr2  '''92000000-0000-0000-0000-000000000006'''
\set fin  '''92000000-0000-0000-0000-000000000007'''
INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (:sa1, 'sa1@tt.test', now()), (:sa2, 'sa2@tt.test', now()), (:cus, 'bf1@tt.test', now()), (:cu2, 'bf2@tt.test', now()),
  (:pr1, 'bfp1@tt.test', now()), (:pr2, 'bfp2@tt.test', now()), (:fin, 'bffin@tt.test', now());
INSERT INTO public.staff_members(user_id) VALUES (:fin);
INSERT INTO public.staff_roles(user_id, role_id) SELECT :fin, id FROM public.roles WHERE key = 'finance';
INSERT INTO public.service_areas(pincode, area_name, city) VALUES ('411061', 'Flow', 'Pune') ON CONFLICT DO NOTHING;
UPDATE public.app_settings SET business_upi_id = 'team@okbank', business_name = 'Tap & Toggle';
SELECT id AS cat FROM public.service_categories WHERE slug = 'plumber' \gset
UPDATE public.service_categories SET estimated_duration_minutes = 60, allow_emergency = true WHERE id = :'cat';
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 12) AS d \gset

-- ---------------------------------------------------------------------------
-- Societies
SET ROLE authenticated;
SELECT public.t_as(:fin);
SELECT public.t_expect($q$SELECT public.save_society(NULL, 'Green', 'Flow', 'Pune', '411061', NULL, true)$q$, '42501', 'finance adds a society');
SELECT public.t_as(:adm);
SELECT public.save_society(NULL, 'Green Park', 'Flow', 'Pune', '411061', 'Main road', true) AS s1 \gset
SELECT public.save_society(NULL, 'Blue Towers', 'Flow', 'Pune', '411061', NULL, true) AS s2 \gset
SELECT public.t_refuse($q$SELECT public.save_society(NULL, 'green park', 'Flow', 'Pune', '411061', NULL, true)$q$, 'already in the list', 'same society twice');
SELECT public.set_society_admin(:'s1', 'sa1@tt.test', true); SELECT public.set_society_admin(:'s2', 'sa2@tt.test', true);
SELECT public.t_refuse(format('SELECT public.set_society_admin(%L, ''nobody@tt.test'', true)', :'s1'), 'No confirmed account', 'unknown admin');
SELECT public.t_refuse(format('SELECT public.set_society_admin(%L, ''bffin@tt.test'', true)', :'s1'), 'separate account', 'staff as society admin');

-- Pros
SELECT public.t_as(:pr1);
SELECT public.save_pro_profile('Flow Pro', '+919892000001', NULL, 5, ARRAY[:'cat']::uuid[], 'Flow', '411061', NULL, NULL, 10, NULL, 'flow1@upi') AS p1 \gset
SELECT public.t_refuse(format('SELECT public.apply_to_society(%L)', :'s1'), 'photo ID', 'applies without an ID');
INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('pro-documents', :pr1 || '/id.jpg', :pr1, '{"mimetype":"image/jpeg","size":1000}');
SELECT public.add_pro_document('id_proof', :pr1 || '/id.jpg') AS doc1 \gset
SELECT public.submit_pro_application();
SELECT public.apply_to_society(:'s1') AS m1 \gset
SELECT public.t_refuse(format('SELECT public.apply_to_society(%L)', :'s1'), 'already applied', 'applies twice');
SELECT public.t_expect(format('SELECT public.society_decide(%L, ''approve'')', :'m1'), '42501', 'pro approves self');
SELECT public.t_expect(format('SELECT public.society_set_check(%L, ''phone'', ''verified'')', :'m1'), '42501', 'pro ticks own check');
SELECT public.t_expect('SELECT * FROM public.society_pros', '42501', 'pro reads the table');
SELECT public.t_expect(format('SELECT public.set_society_admin(%L, ''bfp1@tt.test'', true)', :'s1'), '42501', 'pro makes themselves an admin');
RESET ROLE;
SELECT public.t_expect(format('INSERT INTO public.society_admins(user_id, society_id) VALUES (%L, %L)', :pr1, :'s1'), 'P0001', 'a Pro account becomes a society admin');
SELECT public.t_expect(format('INSERT INTO public.staff_members(user_id) VALUES (%L)', :sa1), 'P0001', 'a society admin becomes staff');
SELECT public.t_expect(format('INSERT INTO public.pros(user_id, full_name, phone) VALUES (%L, ''Sneaky'', ''+919892000099'')', :sa1), 'P0001', 'a society admin becomes a Pro');
SET ROLE authenticated;

-- Another society's admin sees and does nothing here.
SELECT public.t_as(:sa2);
SELECT public.t_assert(public.society_pro_detail(:'m1') IS NULL, 'other society opens the application');
SELECT public.t_expect(format('SELECT public.society_overview(%L)', :'s1'), '42501', 'other society opens the dashboard');
SELECT public.t_expect(format('SELECT public.society_decide(%L, ''reject'', ''not ours'')', :'m1'), '42501', 'other society decides');
SELECT public.t_expect(format('SELECT public.society_open_document(%L)', :'doc1'), '42501', 'other society opens the ID');
SELECT public.t_expect(format('SELECT public.review_pro_document(%L, ''verified'')', :'doc1'), '42501', 'other society accepts the ID');
SELECT public.t_assert((SELECT count(*) FROM storage.objects WHERE bucket_id = 'pro-documents') = 0, 'other society lists ID files');

-- The right admin: every check, then approval.
SELECT public.t_as(:sa1);
SELECT public.t_assert(public.my_context()->'societies'->0->>'name' = 'Green Park' AND NOT (public.my_context()->>'is_staff')::boolean, 'society admin is not staff');
SELECT public.t_assert((SELECT count(*) FROM storage.objects WHERE bucket_id = 'pro-documents') = 1 AND public.society_open_document(:'doc1') = :pr1 || '/id.jpg', 'own applicant''s ID opens');
SELECT public.t_refuse(format('SELECT public.society_decide(%L, ''approve'')', :'m1'), 'photo ID', 'approves without checking the ID');
SELECT public.t_refuse(format('SELECT public.society_set_check(%L, ''identity_document'', ''verified'')', :'m1'), 'accept it first', 'ticks the ID without opening it');
SELECT public.review_pro_document(:'doc1', 'verified');
SELECT public.t_refuse(format('SELECT public.society_decide(%L, ''approve'')', :'m1'), 'Still to check', 'approves with an empty checklist');
SELECT public.society_set_check(:'m1', k, 'verified') FROM unnest(ARRAY['identity_document', 'photo_match', 'phone', 'address_society', 'experience', 'reference']) k;
SELECT public.t_refuse(format('SELECT public.society_decide(%L, ''approve'')', :'m1'), 'Skills', 'approves with one check left');
SELECT public.t_refuse(format('SELECT public.society_set_check(%L, ''skill'', ''rejected'')', :'m1'), 'what is wrong', 'refuses a check without a reason');
SELECT public.t_assert((SELECT status FROM public.pros WHERE id = :'p1') IS NULL, 'society admin cannot read the pros table');
SELECT public.society_set_check(:'m1', 'skill', 'verified', 'Watched them fix a tap');
SELECT public.society_decide(:'m1', 'approve');
SELECT public.t_assert(jsonb_array_length(public.society_pro_detail(:'m1')->'events') >= 9, 'every step is in the history');
SELECT public.t_as(:pr1);
SELECT public.t_assert((public.my_societies()->>'cleared')::boolean, 'pro is cleared');
SELECT public.set_my_availability('available');

-- Manual add is an invitation, never an approval.
SELECT public.t_as(:pr2);
SELECT public.save_pro_profile('Second Flow', '+919892000002', NULL, 5, ARRAY[:'cat']::uuid[], 'Flow', '411061', NULL, NULL, 10, NULL, 'flow2@upi') AS p2 \gset
SELECT public.t_as(:sa1);
SELECT public.society_invite_pro(:'s1', 'Second Flow', '+919892000002', NULL, NULL);
SELECT public.t_refuse(format('SELECT public.society_invite_pro(%L, ''Again'', ''+919892000002'', NULL, NULL)', :'s1'), 'already added', 'invited twice');
SELECT public.t_assert(jsonb_array_length(public.society_overview(:'s1')->'pros') = 1, 'an invitation shows nothing about the Pro');
SELECT public.t_as(:pr2);
SELECT public.t_assert(jsonb_array_length(public.my_societies()->'invites') = 1, 'pro sees the invitation');
INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('pro-documents', :pr2 || '/id.jpg', :pr2, '{"mimetype":"image/jpeg","size":1000}');
SELECT public.add_pro_document('id_proof', :pr2 || '/id.jpg') AS doc2 \gset
SELECT public.submit_pro_application();
SELECT public.apply_to_society(:'s1') AS m2 \gset
SELECT public.t_assert(NOT (public.my_societies()->>'cleared')::boolean AND public.my_societies()->'memberships'->0->>'status' = 'pending', 'accepting is not approval');
-- Our own approval of the account isn't enough either.
SELECT public.t_as(:adm);
SELECT public.review_pro_document(:'doc2', 'verified'); SELECT public.review_pro(:'p2', 'approve');
SELECT public.t_as(:pr2); SELECT public.set_my_availability('available');

-- ---------------------------------------------------------------------------
-- Booking rules
SELECT public.t_as(:cus);
SELECT public.t_refuse($q$SELECT public.save_address(NULL, 'Home', 'Flo', '+919892000011', '', NULL, NULL, 'Flow', 'Pune', 'MH', '411061', NULL, NULL, 'none', false, '12', NULL)$q$, 'both', 'flat without building');
SELECT public.save_address(NULL, 'Old', 'Flo', '+919892000011', '12 Old Road', NULL, NULL, 'Flow', 'Pune', 'MH', '411061', NULL, NULL, 'none') AS aold \gset
SELECT public.save_address(NULL, 'Home', 'Flo', '+919892000011', '', 'Lane 2', NULL, 'Flow', 'Pune', 'MH', '411061', NULL, NULL, 'none', true, 'B-12', 'Green Park', :'s1') AS a \gset
SELECT public.t_assert((SELECT line1 = 'B-12, Green Park' FROM public.addresses WHERE id = :'a'), 'address keeps its one-line form');
\set k1 '92920000-0000-0000-0000-000000000001'
SELECT public.t_refuse(format('SELECT public.create_booking(%L, %L, NULL, ''Tap leaks all night'', ''normal'', %L, ''10:00'', %L, 50, ARRAY[%L])', :'aold', :'cat', :'d', :'k1', :'k1' || '/a.jpg'), 'flat or house number', 'old address without a flat');
SELECT public.t_refuse(format('SELECT public.create_booking(%L, %L, NULL, ''Tap leaks all night'', ''normal'', %L, ''10:00'', %L, 50)', :'a', :'cat', :'d', :'k1'), 'at least one photo', 'no photo');
SELECT public.t_refuse(format('SELECT public.create_booking(%L, %L, NULL, ''leak'', ''normal'', %L, ''10:00'', %L, 50, ARRAY[%L])', :'a', :'cat', :'d', :'k1', :'k1' || '/a.jpg'), 'at least 10', 'no description');
SELECT public.t_refuse(format('SELECT public.create_booking(%L, %L, NULL, ''Tap leaks all night'', ''normal'', %L, ''10:00'', %L, 50, ARRAY[%L])', :'a', :'cat', :'d', :'k1', :'k1' || '/a.jpg'), 'did not upload', 'photo that was never uploaded');
INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('booking-media', :'k1' || '/a.jpg', :cus, '{"mimetype":"image/jpeg","size":1000}');
SELECT public.t_as(:cu2);
SELECT public.t_expect(format('INSERT INTO storage.objects(bucket_id, name, owner_id) VALUES (''booking-media'', %L, %L)', :'k1' || '/b.jpg', :cu2), '42501', 'stranger adds to someone else''s draft');
SELECT public.t_assert((SELECT count(*) FROM storage.objects WHERE name LIKE :'k1' || '%') = 0, 'stranger sees the draft photo');
SELECT public.save_address(NULL, 'Home', 'Two', '+919892000012', '', NULL, NULL, 'Flow', 'Pune', 'MH', '411061', NULL, NULL, 'none', true, '1', 'Two House') AS a2 \gset
SELECT public.t_refuse(format('SELECT public.create_booking(%L, %L, NULL, ''Tap leaks all night'', ''normal'', %L, ''10:00'', %L, 50, ARRAY[%L])', :'a2', :'cat', :'d', :'k1', :'k1' || '/a.jpg'), 'did not upload', 'books with another customer''s photo');
SELECT public.t_as(:cus);
SELECT public.t_refuse(format('SELECT public.create_booking(%L, %L, NULL, ''Tap leaks all night'', ''emergency'', NULL, NULL, %L, 50, ARRAY[%L])', :'a', :'cat', :'k1', :'k1' || '/a.jpg'), '150', 'urgent at the standard price');
SELECT public.t_refuse(format('SELECT public.create_booking(%L, %L, NULL, ''Tap leaks all night'', ''normal'', %L, ''10:00'', %L, 150, ARRAY[%L])', :'a', :'cat', :'d', :'k1', :'k1' || '/a.jpg'), '50', 'standard at the urgent price');
SELECT public.t_refuse(format('SELECT public.create_booking(%L, %L, NULL, ''Tap leaks all night'', ''normal'', %L, ''10:20'', %L, 50, ARRAY[%L])', :'a', :'cat', :'d', :'k1', :'k1' || '/a.jpg'), 'not available', 'time between slots');
SELECT public.t_refuse(format('SELECT public.create_booking(%L, %L, NULL, ''Tap leaks all night'', ''normal'', %L, ''10:00'', %L, 50, ARRAY[%L])', :'a', :'cat', current_date - 1, :'k1', :'k1' || '/a.jpg'), 'within the next', 'yesterday');
SELECT public.create_booking(:'a', :'cat', NULL, 'Tap leaks all night', 'normal', :'d', '10:00', :'k1', 50, ARRAY[:'k1' || '/a.jpg'], :'s1') AS j \gset
SELECT :'j'::jsonb->>'id' AS b \gset
SELECT public.t_assert(:'j'::jsonb->>'reference' LIKE 'TT-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') || '-%', 'reference uses today');
SELECT public.t_assert((SELECT address->>'flat_no' = 'B-12' AND address->>'building' = 'Green Park' AND visit_fee = 50 AND status = 'open' FROM public.bookings WHERE id = :'b'), 'booking snapshot');
SELECT public.t_assert((SELECT count(*) FROM public.booking_attachments WHERE booking_id = :'b' AND kind = 'issue') = 1, 'photo is attached');
SELECT public.t_expect('SELECT * FROM public.booking_fee_splits', '42501', 'customer reads the split');
SELECT public.t_assert((SELECT row_to_json(b)::text FROM (SELECT * FROM public.bookings WHERE id = :'b') b) !~ 'platform|pro_paise', 'no split on the booking');
SELECT public.t_assert(public.my_arrival_code(:'b') IS NULL, 'no arrival code before approval');

-- Slots: only one Pro is cleared here, so 10:00 is taken by the waiting
-- request, and 11:00 leaves no time to travel.
SELECT public.t_assert((SELECT string_agg(to_char(slot, 'HH24MI'), ',' ORDER BY slot) FROM public.booking_slots(:'d', 1, :'cat', :'a', :'s1') WHERE NOT available) = '0900,1000,1100', 'full slots: ' ||
  coalesce((SELECT string_agg(to_char(slot, 'HH24MI'), ',' ORDER BY slot) FROM public.booking_slots(:'d', 1, :'cat', :'a', :'s1') WHERE NOT available), 'none'));
SELECT public.t_refuse(format('SELECT public.t_book(%L, %L, NULL, ''Second leak in the bath'', ''normal'', %L, ''11:00'', NULL, 50, %L)', :'a', :'cat', :'d', :'s1'), 'fully booked', 'books too close to another job');
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.booking_slots(current_date - 1, 3) WHERE available AND ((day + slot) AT TIME ZONE 'Asia/Kolkata') <= now()), 'no past slots');

-- ---------------------------------------------------------------------------
-- Approval
SELECT public.t_expect(format('SELECT public.assign_booking(%L, %L)', :'b', :'p1'), '42501', 'customer assigns');
SELECT public.t_as(:sa1); SELECT public.t_expect(format('SELECT public.assign_booking(%L, %L)', :'b', :'p1'), '42501', 'society admin assigns');
SELECT public.t_as(:pr1); SELECT public.t_expect(format('SELECT public.assign_booking(%L, %L)', :'b', :'p1'), '42501', 'pro assigns themselves');
SELECT public.t_as(:adm);
SELECT public.start_booking_review(:'b'); SELECT public.start_booking_review(:'b');
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'b', :'p2'), 'not approved by Green Park', 'Pro without society approval');
SELECT public.t_assert((SELECT cleared FROM public.suggest_pros(:'b') WHERE pro_id = :'p1') AND NOT (SELECT cleared FROM public.suggest_pros(:'b') WHERE pro_id = :'p2'), 'list marks who is cleared');
SELECT public.t_assert((SELECT waiting FROM public.slot_capacity(:'d') WHERE slot = '10:00') = 1, 'capacity shows the waiting request');
SELECT public.assign_booking(:'b', :'p1');
SELECT public.t_assert((SELECT status = 'assigned' AND approved_at IS NOT NULL AND review_started_at IS NOT NULL AND visit_payment_status = 'due' FROM public.bookings WHERE id = :'b'), 'approved, payment due');

-- No visit before the money.
SELECT public.t_as(:pr1);
SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''on_the_way'')', :'b'), 'visit charge', 'sets off unpaid');
SELECT public.t_refuse(format('SELECT public.record_payment(%L, 50, ''cash'')', :'b'), 'after you mark the work complete', 'pro records the visit charge');
SELECT public.t_assert(NOT (public.booking_visit_payment(:'b') ? 'upi_id') AND NOT (public.booking_visit_payment(:'b') ? 'last'), 'pro sees only the payment state');
SELECT public.t_assert(public.my_arrival_code(:'b') IS NULL, 'pro asks for the arrival code');
SELECT public.t_as(:adm);
SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''on_the_way'')', :'b'), 'visit charge', 'staff sends the Pro unpaid');
SELECT public.t_refuse(format('SELECT public.record_payment(%L, 50, ''cash'')', :'b'), 'only be paid by UPI', 'cash visit charge');
SELECT public.t_as(:cu2); SELECT public.t_expect(format('SELECT public.submit_visit_payment(%L, ''123456789012'')', :'b'), '42501', 'someone else pays');
SELECT public.t_as(:cus);
SELECT public.t_assert(public.booking_visit_payment(:'b')->>'upi_id' = 'team@okbank' AND (public.booking_visit_payment(:'b')->>'amount')::numeric = 50, 'customer gets our UPI ID and amount');
SELECT public.t_expect(format('UPDATE public.bookings SET visit_payment_status = ''paid'' WHERE id = %L', :'b'), '42501', 'customer marks it paid');
SELECT public.t_refuse(format('SELECT public.submit_visit_payment(%L, ''12345'')', :'b'), '12-digit', 'short number');
SELECT public.submit_visit_payment(:'b', '1234 5678 9012');
SELECT public.t_refuse(format('SELECT public.submit_visit_payment(%L, ''123456789013'')', :'b'), 'already checking', 'sends twice');
SELECT public.t_assert(public.booking_visit_payment(:'b')->>'status' = 'checking', 'a claim is not a payment');
SELECT public.t_as(:pr1); SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''on_the_way'')', :'b'), 'visit charge', 'sets off on a claim');
SELECT public.t_as(:cus); SELECT id AS v1 FROM public.visit_payments WHERE booking_id = :'b' \gset
SELECT public.t_expect(format('SELECT public.review_visit_payment(%L, true)', :'v1'), '42501', 'customer verifies own payment');
SELECT public.t_as(:adm);
SELECT public.t_refuse(format('SELECT public.review_visit_payment(%L, false)', :'v1'), 'what is wrong', 'rejects silently');
SELECT public.review_visit_payment(:'v1', false, 'No such number in our account');
SELECT public.t_as(:cus); SELECT public.t_assert(public.booking_visit_payment(:'b')->>'status' = 'due', 'due again');
SELECT public.submit_visit_payment(:'b', '123456789014');
SELECT public.t_as(:fin); SELECT id AS v2 FROM public.visit_payments WHERE booking_id = :'b' AND status = 'submitted' \gset
SELECT public.review_visit_payment(:'v2', true);
SELECT public.t_refuse(format('SELECT public.review_visit_payment(%L, true)', :'v2'), 'already been checked', 'verified twice');
SELECT public.t_as(:cus);
SELECT public.t_assert((SELECT visit_payment_status = 'paid' AND visit_paid_at IS NOT NULL FROM public.bookings WHERE id = :'b') AND (SELECT count(*) FROM public.payment_receipts r JOIN public.payments p ON p.id = r.payment_id WHERE p.booking_id = :'b') = 1, 'paid with one receipt');

-- After approval the customer asks; they don't cancel.
SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''cancelled'', ''Changed my mind'')', :'b'), 'cancellation request', 'self-cancel after approval');
SELECT public.t_refuse(format('SELECT public.reschedule_booking(%L, %L, ''15:00'')', :'b', :'d'), 'Contact support', 'self-move after approval');
SELECT public.request_cancellation(:'b', 'I found another plumber');
SELECT public.t_refuse(format('SELECT public.request_cancellation(%L, ''Please hurry up'')', :'b'), 'already have', 'asks twice');
SELECT id AS cr FROM public.cancellation_requests WHERE booking_id = :'b' \gset
SELECT public.t_expect(format('SELECT public.decide_cancellation(%L, true, ''Fine by me'')', :'cr'), '42501', 'customer decides');
SELECT public.t_as(:adm); SELECT public.decide_cancellation(:'cr', false, 'The Pro is already on your road');
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = :'b') = 'assigned', 'visit is still on');

-- ---------------------------------------------------------------------------
-- Arrival
SELECT public.t_as(:cus); SELECT public.my_arrival_code(:'b') AS code \gset
SELECT CASE WHEN :'code' = '0000' THEN '1111' ELSE '0000' END AS bad \gset
SELECT public.t_as(:pr1);
SELECT public.t_refuse(format('SELECT public.confirm_arrival_code(%L, %L)', :'b', :'code'), 'on my way', 'code before setting off');
SELECT public.transition_booking(:'b', 'on_the_way');
SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''arrived'')', :'b'), 'arrival code', 'arrives without the code');
SELECT public.t_refuse(format('SELECT public.mark_arrived(%L)', :'b'), 'arrival code', 'arrives by location');
SELECT public.t_expect('SELECT * FROM public.booking_arrival_codes', '42501', 'pro reads the code table');
SELECT public.t_as(:pr2); SELECT public.t_expect(format('SELECT public.confirm_arrival_code(%L, %L)', :'b', :'code'), '42501', 'another Pro uses the code');
SELECT public.t_as(:pr1);
SELECT public.confirm_arrival_code(:'b', :'bad') FROM generate_series(1, 5);
SELECT public.t_assert((public.confirm_arrival_code(:'b', :'code')->>'locked')::boolean, 'guessing is stopped, even with the right code');
SELECT public.t_assert((SELECT count(*) FROM public.booking_code_attempts) = 0, 'pro reads the attempts');
RESET ROLE;
SELECT public.t_assert((SELECT count(*) FROM public.booking_code_attempts WHERE booking_id = :'b' AND NOT ok) = 5, 'attempts are recorded');
ALTER TABLE public.booking_code_attempts DISABLE TRIGGER trg_booking_code_attempts_fixed;
UPDATE public.booking_code_attempts SET created_at = created_at - interval '16 minutes' WHERE booking_id = :'b';
UPDATE public.booking_arrival_codes SET created_at = created_at - interval '1 hour' WHERE booking_id = :'b';
ALTER TABLE public.booking_code_attempts ENABLE TRIGGER trg_booking_code_attempts_fixed;
SET ROLE authenticated;
SELECT public.t_assert((public.confirm_arrival_code(:'b', :'code')->>'ok')::boolean, 'right code after the pause');
SELECT public.t_assert(NOT (public.confirm_arrival_code(:'b', :'code')->>'ok')::boolean, 'code works once');
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = :'b') = 'arrived', 'arrived');
RESET ROLE;
SELECT public.t_assert((SELECT (platform_paise, pro_paise, status) = (2000, 3000, 'confirmed'::public.visit_fee_status) FROM public.visit_fees WHERE booking_id = :'b'), 'split from the booking');
SET ROLE authenticated;

-- Extra work only after the customer agrees.
SELECT public.submit_estimate(:'b', 'New washer and fitting', '[{"kind":"labour","description":"Fitting","quantity":1,"unit_price":200}]') AS est \gset
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''in_progress'')', :'b'), 'P0001', 'works before approval');
SELECT public.t_as(:cus); SELECT public.decide_estimate(:'est'::uuid, true);

-- ---------------------------------------------------------------------------
-- Completion
SELECT public.t_as(:pr1);
SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''work_completed'')', :'b'), 'photo of the finished work', 'done without a photo');
SELECT public.t_as(:cus);
INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('booking-media', :'b' || '/fake.jpg', :cus, '{"mimetype":"image/jpeg","size":1000}');
SELECT public.t_refuse(format('SELECT public.add_booking_attachments(%L, ''after'', ARRAY[%L])', :'b', :'b' || '/fake.jpg'), 'Only the Pro', 'customer supplies the proof');
SELECT public.t_as(:pr1);
INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('booking-media', :'b' || '/done.jpg', :pr1, '{"mimetype":"image/jpeg","size":1000}');
SELECT public.add_booking_attachments(:'b', 'after', ARRAY[:'b' || '/done.jpg']);
SELECT public.transition_booking(:'b', 'work_completed');
SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''closed'')', :'b'), 'completion code', 'pro closes it');
SELECT public.t_assert(public.my_completion_code(:'b') IS NULL AND NOT EXISTS (SELECT 1 FROM public.notifications WHERE title ~ 'completion code is'), 'pro cannot see the code');
SELECT public.t_expect('SELECT * FROM public.booking_completion_codes', '42501', 'pro reads the hash');
SELECT public.t_as(:cus);
SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''closed'')', :'b'), 'completion code', 'customer closes it without the code');
SELECT public.my_completion_code(:'b')->>'code' AS otp \gset
SELECT public.t_assert(:'otp' ~ '^[0-9]{6}$', 'customer has a 6-digit code');
SELECT public.t_refuse(format('SELECT public.resend_completion_code(%L)', :'b'), 'a moment ago', 'floods codes');
-- Not finished after all: reopening kills the code and asks for a new photo.
SELECT public.transition_booking(:'b', 'in_progress', 'Still dripping');
SELECT public.t_assert(public.my_completion_code(:'b') IS NULL AND NOT EXISTS (SELECT 1 FROM public.notifications WHERE event = 'completion.code' AND title LIKE '%' || :'otp'), 'old code is gone');
SELECT public.t_as(:pr1);
SELECT public.t_refuse(format('SELECT public.transition_booking(%L, ''work_completed'')', :'b'), 'photo of the finished work', 'old photo used again');
INSERT INTO storage.objects(bucket_id, name, owner_id, metadata) VALUES ('booking-media', :'b' || '/done2.jpg', :pr1, '{"mimetype":"image/jpeg","size":1000}');
SELECT pg_sleep(0.01);
SELECT public.add_booking_attachments(:'b', 'after', ARRAY[:'b' || '/done2.jpg']);
SELECT public.transition_booking(:'b', 'work_completed');
SELECT public.t_as(:cus); SELECT public.my_completion_code(:'b')->>'code' AS otp \gset
SELECT CASE WHEN :'otp' = '000000' THEN '111111' ELSE '000000' END AS bad \gset
SELECT public.t_as(:pr2); SELECT public.t_expect(format('SELECT public.confirm_completion(%L, %L)', :'b', :'otp'), '42501', 'another Pro completes it');
SELECT public.t_as(:pr1);
SELECT public.confirm_completion(:'b', :'bad') FROM generate_series(1, 5);
SELECT public.t_assert((public.confirm_completion(:'b', :'otp')->>'expired')::boolean, 'five wrong tries end this code');
RESET ROLE; UPDATE public.booking_completion_codes SET sent_at = now() - interval '2 minutes' WHERE booking_id = :'b'; SET ROLE authenticated;
SELECT public.resend_completion_code(:'b');
RESET ROLE;
UPDATE public.booking_completion_codes SET expires_at = now() - interval '1 minute' WHERE booking_id = :'b';
SET ROLE authenticated;
SELECT public.t_as(:cus); SELECT public.t_assert(public.my_completion_code(:'b')->>'code' IS NULL, 'expired code is not shown');
RESET ROLE; SELECT right(n.title, 6) AS otp FROM public.booking_completion_codes c JOIN public.notifications n ON n.id = c.notification_id WHERE c.booking_id = :'b' \gset
SELECT public.t_assert((SELECT code_hash !~ :'otp' FROM public.booking_completion_codes WHERE booking_id = :'b'), 'only a hash is stored');
SET ROLE authenticated;
SELECT public.t_as(:pr1); SELECT public.t_assert((public.confirm_completion(:'b', :'otp')->>'expired')::boolean, 'expired code refused');
RESET ROLE; UPDATE public.booking_completion_codes SET expires_at = now() + interval '9 minutes' WHERE booking_id = :'b'; SET ROLE authenticated;
SELECT public.t_assert((public.confirm_completion(:'b', :'otp')->>'ok')::boolean, 'right code completes it');
SELECT public.t_refuse(format('SELECT public.confirm_completion(%L, %L)', :'b', :'otp'), 'Mark the work', 'completes twice');
SELECT public.t_as(:cus);
SELECT public.t_assert((SELECT status = 'closed' AND closed_at IS NOT NULL FROM public.bookings WHERE id = :'b'), 'completed');
SELECT public.t_assert((SELECT amount_payable = 50 + 200 + b.base_amount AND amount_paid = 50 FROM public.payments p JOIN public.bookings b ON b.id = p.booking_id WHERE b.id = :'b'), 'bill adds up');

-- ---------------------------------------------------------------------------
-- Rating
SELECT public.t_refuse(format('SELECT public.t_book(%L, %L, NULL, ''Another job please'', ''normal'', %L, ''15:00'', NULL, 50, %L)', :'a', :'cat', :'d', :'s1'), 'rate your last visit', 'books again unrated');
SELECT public.t_refuse(format('SELECT public.submit_review(%L, 3)', :'b'), 'what went wrong', '3 stars without a word');
SELECT public.t_refuse(format('SELECT public.submit_review(%L, 1, ''bad'')', :'b'), 'what went wrong', '1 star, too short');
SELECT public.submit_review(:'b', 3, 'Came late and left a mess');
SELECT public.t_refuse(format('SELECT public.submit_review(%L, 5)', :'b'), 'already been rated', 'rates twice');
SELECT public.t_as(:cu2); SELECT public.t_expect(format('SELECT public.submit_review(%L, 1, ''Never met them at all'')', :'b'), '42501', 'rates another customer''s job');
SELECT public.t_as(:adm);
SELECT public.handle_review((SELECT id FROM public.reviews WHERE booking_id = :'b'), 'Spoke to both');
SELECT public.t_expect(format('SELECT public.handle_review(%L, ''again'')', (SELECT id FROM public.reviews WHERE booking_id = :'b')), 'P0001', 'handled twice');

-- The society sees the work, not the customer.
SELECT public.t_as(:sa1);
SELECT public.t_assert(jsonb_array_length(public.society_pro_detail(:'m1')->'jobs') = 1 AND public.society_pro_detail(:'m1')::text !~ 'Flo |9892000011|B-12', 'service history without the customer');

-- Paying the Pro
SELECT public.t_as(:pr1);
SELECT public.t_assert((public.my_payouts()->>'owed')::numeric = 30, 'we owe the Pro 30');
SELECT public.t_expect(format('SELECT public.record_pro_payout(%L, 30, ''UTR0001'')', :'p1'), '42501', 'pro records own payout');
SELECT public.t_assert((public.my_platform_dues()->>'to_pay')::numeric = 0, 'and the Pro owes us nothing');
SELECT public.t_as(:fin);
SELECT public.t_refuse(format('SELECT public.record_pro_payout(%L, 31, ''UTR0001'')', :'p1'), 'up to that amount', 'overpays');
SELECT public.record_pro_payout(:'p1', 30, 'UTR0001');
SELECT public.t_expect(format('SELECT public.record_pro_payout(%L, 1, ''UTR0002'')', :'p1'), 'P0001', 'pays twice');

-- ---------------------------------------------------------------------------
-- Cancelling and rejecting before approval; urgent; refunds
SELECT public.t_as(:cus);
SELECT public.t_book(:'a', :'cat', NULL, 'Sink is blocked again', 'normal', :'d', '15:00', NULL, 50, :'s1')->>'id' AS b2 \gset
SELECT public.transition_booking(:'b2', 'cancelled', 'Fixed it myself');
SELECT public.t_assert((SELECT visit_payment_status = 'not_due' FROM public.bookings WHERE id = :'b2'), 'free to cancel while waiting');
SELECT public.t_book(:'a', :'cat', NULL, 'Something quite impossible', 'normal', :'d', '15:00', NULL, 50, :'s1')->>'id' AS b3 \gset
SELECT public.t_expect(format('SELECT public.reject_booking(%L, ''Not possible'')', :'b3'), '42501', 'customer rejects');
SELECT public.t_as(:adm);
SELECT public.t_refuse(format('SELECT public.reject_booking(%L, '''')', :'b3'), 'reason', 'rejects silently');
SELECT public.reject_booking(:'b3', 'We do not do this work');
SELECT public.t_assert((SELECT status = 'cancelled' AND rejected_at IS NOT NULL FROM public.bookings WHERE id = :'b3'), 'rejected');
SELECT public.t_as(:cus);
SELECT public.t_book(:'a', :'cat', NULL, 'Water everywhere, please hurry', 'emergency', NULL, NULL, NULL, 150, :'s1')->>'id' AS u \gset
SELECT public.t_as(:adm); SELECT public.assign_booking(:'u', :'p1');
SELECT public.t_as(:cus); SELECT public.t_assert((public.booking_visit_payment(:'u')->>'amount')::numeric = 150, 'urgent is 150');
SELECT public.t_refuse(format('SELECT public.submit_visit_payment(%L, ''123456789014'')', :'u'), 'already been used', 'one transfer for two jobs');
SELECT public.submit_visit_payment(:'u', '223456789014');
SELECT public.t_as(:adm); SELECT public.review_visit_payment((SELECT id FROM public.visit_payments WHERE booking_id = :'u'), true);
SELECT public.t_as(:cus); SELECT public.request_cancellation(:'u', 'The water has stopped now');
SELECT public.t_as(:adm); SELECT public.decide_cancellation((SELECT id FROM public.cancellation_requests WHERE booking_id = :'u'), true, 'Nobody had set off yet', true);
SELECT public.t_assert((SELECT status = 'cancelled' AND visit_payment_status = 'refund_due' FROM public.bookings WHERE id = :'u'), 'refund is due');
SELECT public.t_as(:fin); SELECT public.record_refund(:'u', 150, 'Cancelled before the visit', 'RFU1');
SELECT public.t_assert((SELECT visit_payment_status = 'refunded' FROM public.bookings WHERE id = :'u'), 'refunded');
SELECT public.t_as(:cus);
SELECT public.t_book(:'a', :'cat', NULL, 'Water everywhere, once more', 'emergency', NULL, NULL, NULL, 150, :'s1')->>'id' AS u2 \gset
RESET ROLE;
SELECT public.t_assert((SELECT (platform_paise, pro_paise, is_urgent) = (10000, 5000, true) FROM public.booking_fee_splits WHERE booking_id = :'u2'), 'urgent split 100 + 50');
SET ROLE authenticated;
SELECT public.t_as(:adm); SELECT public.assign_booking(:'u2', :'p1');

-- A payment that was wrong stops the visit again; a waiver lets it go ahead.
SELECT public.record_payment(:'u2', 150, 'upi', '323456789014');
SELECT public.t_assert((SELECT visit_payment_status FROM public.bookings WHERE id = :'u2') = 'paid', 'staff can record a UPI transfer');
SELECT public.void_payment((SELECT t.id FROM public.payment_transactions t JOIN public.payments p ON p.id = t.payment_id WHERE p.booking_id = :'u2'), 'Bounced');
SELECT public.t_assert((SELECT visit_payment_status FROM public.bookings WHERE id = :'u2') = 'due', 'due again after voiding');
SELECT public.waive_visit_charge(:'u2', 'Our mistake last time');
SELECT public.t_as(:pr1); SELECT public.transition_booking(:'u2', 'on_the_way');

-- Taking approval away: not while they are on a job; afterwards it takes their jobs.
SELECT public.t_as(:sa1);
SELECT public.t_refuse(format('SELECT public.society_decide(%L, ''suspend'', ''Resident complaint'')', :'m1'), 'job in progress', 'suspends mid-visit');
SELECT public.t_as(:adm); SELECT public.transition_booking(:'u2', 'cancelled', 'Test over');
SELECT public.t_as(:cus); SELECT public.t_book(:'a', :'cat', NULL, 'Shower head is broken', 'normal', :'d', '16:00', NULL, 50, :'s1')->>'id' AS b4 \gset
SELECT public.t_as(:adm); SELECT public.assign_booking(:'b4', :'p1');
SELECT public.t_as(:sa1);
SELECT public.society_decide(:'m1', 'suspend', 'Resident complaint');
SELECT public.t_as(:adm);
SELECT public.t_assert((SELECT status = 'open' AND pro_id IS NULL AND visit_payment_status = 'not_due' FROM public.bookings WHERE id = :'b4'), 'job goes back to our team');
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'b4', :'p1'), 'not approved by', 'suspended Pro is given a job');
SELECT public.t_as(:sa1); SELECT public.society_decide(:'m1', 'reinstate');
-- A new photo or name means the society checks again.
SELECT public.t_as(:pr1);
SELECT public.save_pro_profile('Renamed Pro', '+919892000001', NULL, 5, ARRAY[:'cat']::uuid[], 'Flow', '411061', NULL, NULL, 10, NULL, 'flow1@upi');
SELECT public.t_assert(NOT (public.my_societies()->>'cleared')::boolean AND public.my_societies()->'memberships'->0->>'status' = 'pending', 'new name needs a new society check');
SELECT public.t_as(:adm); SELECT public.review_pro(:'p1', 'approve');
SELECT public.t_refuse(format('SELECT public.assign_booking(%L, %L)', :'b4', :'p1'), 'not approved by', 'our approval does not replace the society''s');

SELECT public.t_as(:cus);
SELECT public.t_assert((public.my_bookings('all', 2)->>'total')::int = 6 AND jsonb_array_length(public.my_bookings('all', 2, 0)->'rows') = 2 AND (public.my_bookings('completed')->'rows'->0->>'rating')::int = 3
  AND (public.my_bookings('cancelled')->>'total')::int = 4 AND public.my_bookings()::text !~ 'platform|pro_paise', 'own history, page by page: ' || public.my_bookings('all', 1)::text);
SELECT public.t_as(:cu2); SELECT public.t_assert((public.my_bookings()->>'total')::int = 0, 'nobody else''s history');

-- Daily numbers go past 99 without breaking.
RESET ROLE;
UPDATE public.ref_counters SET value = 99 WHERE scope = 'booking_day' AND period = to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') RETURNING value;
SELECT public.t_assert(public.tt_next_booking_reference() LIKE 'TT-%-100', 'hundredth booking of the day');
UPDATE public.app_settings SET business_upi_id = NULL;
\echo '  booking flow: ok'
