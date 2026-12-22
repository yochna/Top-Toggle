-- Marketplace: Pro self-service signup, customer isolation, job pool
-- matching, claim race/overlap, release/exclusion, status flow, live location.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

-- Test helper (throwaway DB): run SQL, expect an error with this SQLSTATE.
CREATE OR REPLACE FUNCTION public.t_expect(p_sql text, p_code text, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RAISE EXCEPTION 'ASSERTION FAILED: % (no error)', p_what USING ERRCODE = 'XX000';
EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE = 'XX000' THEN RAISE; END IF;
  IF SQLSTATE <> p_code THEN RAISE EXCEPTION 'ASSERTION FAILED: % (got % %)', p_what, SQLSTATE, SQLERRM; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.t_assert(p_ok boolean, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'ASSERTION FAILED: %', p_what; END IF; END $$;
GRANT EXECUTE ON FUNCTION public.t_expect(text, text, text), public.t_assert(boolean, text) TO authenticated, anon;

\set adm  '''10000000-0000-0000-0000-000000000001'''
\set cus1 '''10000000-0000-0000-0000-000000000002'''
\set cus2 '''10000000-0000-0000-0000-000000000003'''
\set pro1 '''10000000-0000-0000-0000-000000000004'''
\set pro2 '''10000000-0000-0000-0000-000000000005'''
\set pro3 '''10000000-0000-0000-0000-000000000006'''

INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
  (:adm, 'adm@tt.test', now()), (:cus1, 'cus1@tt.test', now()), (:cus2, 'cus2@tt.test', now()),
  (:pro1, 'pro1@tt.test', now()), (:pro2, 'pro2@tt.test', now()), (:pro3, 'pro3@tt.test', now());
INSERT INTO public.staff_members(user_id) VALUES (:adm);
INSERT INTO public.staff_roles(user_id, role_id) SELECT :adm, id FROM public.roles WHERE key = 'super_admin';
INSERT INTO public.service_areas(pincode, area_name, city) VALUES ('411001', 'Camp', 'Pune'), ('411038', 'Kothrud', 'Pune') ON CONFLICT (pincode) DO NOTHING;
UPDATE public.app_settings SET max_bookings_per_slot = 5;
SELECT id AS elec FROM public.service_categories WHERE slug = 'electrician' \gset
SELECT id AS plum FROM public.service_categories WHERE slug = 'plumber' \gset
SELECT id AS fan FROM public.service_subcategories WHERE category_id = :'elec' ORDER BY display_order LIMIT 1 \gset
INSERT INTO public.service_pricing(category_id, pricing_type, amount) VALUES (:'elec', 'inspection', 199);
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 1) AS tmr \gset

-- ---------------------------------------------------------------------------
-- Anonymous visitors: public catalogue and pincode check only.
SET ROLE anon;
SELECT public.t_assert((SELECT count(*) FROM public.service_categories) = 8, 'anon sees 8 categories');
SELECT public.t_assert((public.check_pincode('411001')->>'served')::boolean, '411001 served');
SELECT public.t_assert(NOT (public.check_pincode('560001')->>'served')::boolean, '560001 not served');
SELECT public.t_expect('SELECT * FROM public.bookings', '42501', 'anon reads bookings');
RESET ROLE;

-- Old payout signatures are gone.
SELECT public.t_assert((SELECT count(*) FROM pg_proc WHERE proname = 'save_pro_profile') = 1, 'one save_pro_profile signature');

-- ---------------------------------------------------------------------------
-- Pro onboarding
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :pro1, false);
-- Pune Camp, 10 km radius, electrician. A new Pro is a draft until staff verify them.
SELECT public.save_pro_profile('Pro One', '+919800000001', 'Wiring and fans', 6, ARRAY[:'elec']::uuid[], 'Camp', '411001', 18.5196, 73.8553, 10, NULL, 'pro1@upi') AS p1 \gset
SELECT public.t_assert((SELECT status FROM public.pros WHERE id = :'p1') = 'draft', 'pro1 is not live after signup');
SELECT public.t_expect('SELECT public.set_my_availability(''available'')', 'P0001', 'unverified pro goes on duty');
SELECT public.t_expect('SELECT public.submit_pro_application()', 'P0001', 'submit without a photo ID');
INSERT INTO storage.objects(bucket_id, name, owner, owner_id, metadata) VALUES ('pro-documents', :pro1 || '/id.jpg', :pro1::uuid, :pro1, '{"mimetype":"image/jpeg","size":1000}');
SELECT public.t_expect(format('INSERT INTO storage.objects(bucket_id, name, owner_id) VALUES (''pro-documents'', %L, %L)', :pro2 || '/x.jpg', :pro1), '42501', 'upload into another pro folder');
SELECT public.add_pro_document('id_proof', :pro1 || '/id.jpg') AS d1 \gset
SELECT public.submit_pro_application();
SELECT public.t_assert((SELECT status FROM public.pros WHERE id = :'p1') = 'pending', 'pro1 pending after submit');
SELECT public.t_expect(format('SELECT public.review_pro(%L, ''approve'')', :'p1'), '42501', 'pro approves self');
SELECT public.t_expect(format('SELECT public.review_pro_document(%L, ''verified'')', :'d1'), '42501', 'pro verifies own document');
SELECT public.t_expect($q$UPDATE public.pros SET status = 'approved'$q$, '42501', 'pro self-edits status');

-- Pro two: Mumbai (far), electrician, but lists 411038 as an extra pincode.
SELECT set_config('request.jwt.claim.sub', :pro2, false);
SELECT public.save_pro_profile('Pro Two', '+919800000002', NULL, 2, ARRAY[:'elec']::uuid[], 'Andheri', '400053', 19.1136, 72.8697, 10, ARRAY['411038'], 'pro2@upi') AS p2 \gset

-- Pro three: Pune, plumber only.
SELECT set_config('request.jwt.claim.sub', :pro3, false);
SELECT public.save_pro_profile('Pro Three', '+919800000003', NULL, 4, ARRAY[:'plum']::uuid[], 'Camp', '411001', 18.52, 73.856, 10, NULL, 'pro3@upi') AS p3 \gset
-- A Pro cannot see other Pros.
SELECT public.t_assert((SELECT count(*) FROM public.pros) = 1, 'pro sees only self');
SELECT public.t_assert((SELECT count(*) FROM public.pro_documents) = 0 AND (SELECT count(*) FROM storage.objects WHERE bucket_id = 'pro-documents') = 0, 'pro cannot see another pro document');

SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.t_assert((SELECT count(*) FROM public.pros WHERE status = 'approved') = 0, 'nobody is live before review');
SELECT public.t_expect(format('SELECT public.review_pro(%L, ''approve'')', :'p1'), 'P0001', 'approve before the ID is verified');
SELECT public.review_pro_document(:'d1', 'verified');
SELECT public.review_pro(:'p1', 'approve');
SELECT public.t_assert((SELECT approved_by FROM public.pros WHERE id = :'p1') = :adm::uuid, 'approver recorded');
RESET ROLE;
-- The other two go through the same path; shortened here.
UPDATE public.pros SET status = 'approved', approved_by = :adm, approved_at = now() WHERE id IN (:'p2', :'p3');
SET ROLE authenticated;
SELECT public.t_assert(public.pro_payout(:'p2')->>'upi_id' = 'pro2@upi', 'pro2 payout is UPI');
SELECT public.t_expect('SELECT bank_upi_id FROM public.pros', '42501', 'payout column read directly');
RESET ROLE;
SELECT public.t_assert((SELECT count(*) FROM public.pros WHERE bank_account_holder IS NOT NULL OR bank_account_number IS NOT NULL OR bank_ifsc IS NOT NULL) = 0, 'no bank payout details stored');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :pro1, false); SELECT public.set_my_availability('available');
SELECT set_config('request.jwt.claim.sub', :pro2, false); SELECT public.set_my_availability('available');
SELECT set_config('request.jwt.claim.sub', :pro3, false); SELECT public.set_my_availability('available');
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.audit_logs WHERE action = 'pro.profile_saved'), 'profile save audited');
SELECT public.t_expect(format('SELECT public.review_pro(%L, ''approve'')', :'p1'), 'P0001', 'approve twice');
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.audit_logs WHERE details::text LIKE '%@upi%'), 'UPI id is not in the audit log');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Customers: addresses and isolation
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :cus1, false);
SELECT public.t_expect($q$SELECT public.save_address(NULL, 'Home', 'Cus One', '+919811111111', '12 MG Road', NULL, NULL, 'Camp', 'Pune', 'MH', '41100', NULL, NULL, 'none')$q$, 'P0001', 'bad pincode');
-- 2 km from Pro One.
SELECT public.save_address(NULL, 'Home', 'Cus One', '+919811111111', '12 MG Road', NULL, NULL, 'Camp', 'Pune', 'MH', '411001', 18.5300, 73.8700, 'gps') AS a1 \gset
-- Kothrud, no coordinates (pincode match only).
SELECT public.save_address(NULL, 'Office', 'Cus One', '+919811111111', '5 Paud Road', NULL, NULL, 'Kothrud', 'Pune', 'MH', '411038', NULL, NULL, 'none') AS a1b \gset
-- Unserved pincode.
SELECT public.save_address(NULL, 'Parents', 'Cus One', '+919811111111', '1 Brigade Rd', NULL, NULL, 'CBD', 'Bengaluru', 'KA', '560001', NULL, NULL, 'none') AS a1c \gset
SELECT public.t_assert((SELECT count(*) FROM public.addresses WHERE is_default) = 1, 'one default address');

SELECT set_config('request.jwt.claim.sub', :cus2, false);
SELECT public.save_address(NULL, 'Home', 'Cus Two', '+919822222222', '9 East St', NULL, NULL, 'Camp', 'Pune', 'MH', '411001', 18.5150, 73.8800, 'map') AS a2 \gset
SELECT public.t_assert((SELECT count(*) FROM public.addresses) = 1, 'cus2 sees only own address');
SELECT public.t_expect(format('SELECT public.create_booking(%L, %L, NULL, %L, ''normal'', %L, ''10:00'', NULL, 50)', :'a1', :'elec', 'Fan broken', :'tmr'), 'P0001', 'book on another user address');

-- Customer one posts jobs.
SELECT set_config('request.jwt.claim.sub', :cus1, false);
SELECT public.t_expect(format('SELECT public.create_booking(%L, %L, NULL, %L, ''normal'', %L, ''10:00'', NULL, 50)', :'a1c', :'elec', 'Fan broken', :'tmr'), 'P0001', 'unserved pincode');
SELECT public.t_expect('INSERT INTO public.bookings(customer_id) VALUES (auth.uid())', '42501', 'direct booking insert');
SELECT public.create_booking(:'a1', :'elec', :'fan', 'Ceiling fan not spinning', 'normal', :'tmr', '10:00', NULL, 50) AS j1 \gset
SELECT (:'j1'::jsonb->>'id') AS b1 \gset
SELECT public.t_assert((:'j1'::jsonb->>'pros_notified')::int = 1, 'only pro1 notified for b1 (got ' || (:'j1'::jsonb->>'pros_notified') || ')');
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = :'b1') = 'open', 'b1 open');
SELECT public.t_assert((SELECT base_amount FROM public.bookings WHERE id = :'b1') = 199, 'pricing snapshot');
SELECT public.t_expect(format('SELECT public.create_booking(%L, %L, %L, %L, ''normal'', %L, ''10:00'', NULL, 50)', :'a1', :'elec', :'fan', 'Ceiling fan not spinning', :'tmr'), 'P0001', 'duplicate within 10 min');
SELECT (public.create_booking(:'a1b', :'elec', NULL, 'Switchboard sparking in office', 'normal', :'tmr', '10:00', NULL, 50)->>'id') AS b2 \gset
SELECT (public.create_booking(:'a1', :'elec', NULL, 'Install new light points', 'normal', :'tmr', '10:00', NULL, 50)->>'id') AS b3 \gset

SELECT set_config('request.jwt.claim.sub', :cus2, false);
SELECT public.t_assert((SELECT count(*) FROM public.bookings) = 0, 'cus2 sees no bookings of cus1');
SELECT public.t_assert(public.booking_pro_card(:'b1') IS NULL, 'cus2 gets no pro card for cus1 job');

-- ---------------------------------------------------------------------------
-- Pool visibility & matching
SELECT set_config('request.jwt.claim.sub', :pro1, false);
SELECT public.t_assert((SELECT count(*) FROM public.open_jobs() WHERE id::text IN (:'b1', :'b3')) = 2 AND (SELECT count(*) FROM public.open_jobs()) = 2, 'pro1 sees b1 and b3 by radius only, got ' || (SELECT count(*) FROM public.open_jobs()));
SELECT public.t_assert((SELECT count(*) FROM public.bookings) = 0, 'pool listing does not expose booking rows');
SELECT public.t_assert(public.job_contact(:'b1') IS NULL, 'no contact before claim');

SELECT set_config('request.jwt.claim.sub', :pro2, false);
SELECT public.t_assert((SELECT array_agg(id::text) FROM public.open_jobs()) = ARRAY[:'b2'], 'pro2 sees only the 411038 job');

SELECT set_config('request.jwt.claim.sub', :pro3, false);
SELECT public.t_assert((SELECT count(*) FROM public.open_jobs()) = 0, 'plumber sees no electrician jobs');
SELECT public.t_expect(format('SELECT public.claim_booking(%L)', :'b1'), 'P0001', 'unskilled claim');

-- Off-duty Pros see nothing and cannot claim.
SELECT set_config('request.jwt.claim.sub', :pro1, false);
SELECT public.set_my_availability('off_duty');
SELECT public.t_expect(format('SELECT public.claim_booking(%L)', :'b1'), 'P0001', 'off-duty claim');
SELECT public.set_my_availability('available');

-- Claim: first wins.
SELECT public.claim_booking(:'b1');
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = :'b1') = 'assigned', 'b1 assigned');
SELECT public.t_assert((public.job_contact(:'b1')->>'phone') = '+919811111111', 'pro gets contact after claim');
-- Same slot overlaps with b1.
SELECT public.t_expect(format('SELECT public.claim_booking(%L)', :'b3'), 'P0001', 'overlapping claim');
SELECT set_config('request.jwt.claim.sub', :pro2, false);
SELECT public.t_expect(format('SELECT public.claim_booking(%L)', :'b1'), 'P0001', 'second claim of taken job');
SELECT public.claim_booking(:'b2');

-- Customer sees the Pro card (with phone while live).
SELECT set_config('request.jwt.claim.sub', :cus1, false);
SELECT public.t_assert((public.booking_pro_card(:'b1')->>'name') = 'Pro One', 'customer sees pro card');
SELECT public.t_assert((SELECT count(*) FROM public.pros) = 0, 'customer cannot list pros');

-- Release puts it back and excludes the Pro.
SELECT set_config('request.jwt.claim.sub', :pro2, false);
SELECT public.t_expect(format('SELECT public.release_booking(%L, %L)', :'b2', ''), 'P0001', 'release needs reason');
SELECT public.release_booking(:'b2', 'Too far after all');
SELECT public.t_assert((SELECT count(*) FROM public.open_jobs()) = 0, 'released job hidden from releasing pro');
SELECT public.t_expect(format('SELECT public.claim_booking(%L)', :'b2'), 'P0001', 'reclaim after release');
SELECT set_config('request.jwt.claim.sub', :cus1, false);
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = :'b2') = 'open', 'b2 back to open');

-- Staff assignment fallback: suggest + assign.
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.suggest_pros(:'b3') s WHERE s.pro_id = :'p1'), 'suggest pro1 for b3');
SELECT public.t_expect(format('SELECT public.assign_booking(%L, %L)', :'b3', :'p3'), 'P0001', 'assign unskilled pro');
SELECT public.t_expect(format('SELECT public.assign_booking(%L, %L)', :'b3', :'p1'), 'P0001', 'assign overlapping slot');

-- ---------------------------------------------------------------------------
-- Status flow & live location
SELECT set_config('request.jwt.claim.sub', :pro1, false);
SELECT public.t_expect(format('SELECT public.update_my_location(%L, 18.52, 73.86)', :'b1'), 'P0001', 'location before on the way');
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''closed'')', :'b1'), 'P0001', 'pro closes job');
SELECT public.transition_booking(:'b1', 'on_the_way');
SELECT public.update_my_location(:'b1', 18.5250, 73.8620, 15);
SELECT set_config('request.jwt.claim.sub', :cus1, false);
SELECT public.t_assert((SELECT count(*) FROM public.pro_locations WHERE booking_id = :'b1') = 1, 'customer sees live location');
SELECT set_config('request.jwt.claim.sub', :cus2, false);
SELECT public.t_assert((SELECT count(*) FROM public.pro_locations) = 0, 'other customer cannot see location');
SELECT set_config('request.jwt.claim.sub', :pro1, false);
SELECT public.transition_booking(:'b1', 'arrived');
SELECT public.t_assert((SELECT count(*) FROM public.pro_locations WHERE booking_id = :'b1') = 0, 'location deleted on arrival');
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''in_progress'')', :'b1'), 'P0001', 'work before arrival is confirmed');
SELECT set_config('request.jwt.claim.sub', :cus1, false);
SELECT public.confirm_visit(:'b1');
SELECT set_config('request.jwt.claim.sub', :pro1, false);
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''in_progress'')', :'b1'), 'P0001', 'work before the visit charge is paid');
SELECT public.record_payment(:'b1', 50, 'cash');
SELECT public.transition_booking(:'b1', 'in_progress');
SELECT public.transition_booking(:'b1', 'work_completed');
SELECT set_config('request.jwt.claim.sub', :cus1, false);
SELECT public.transition_booking(:'b1', 'closed');
SELECT set_config('request.jwt.claim.sub', :pro1, false);
SELECT public.t_assert((SELECT count(*) FROM public.bookings WHERE id = :'b1') = 0, 'address no longer readable by the pro after close');
SELECT public.t_assert((SELECT area FROM public.pro_jobs(:'b1')) = 'Camp', 'pro still sees own job history without the address');
SELECT set_config('request.jwt.claim.sub', :cus1, false);
SELECT public.t_assert((SELECT count(*) FROM public.booking_status_history WHERE booking_id = :'b1') >= 6, 'history recorded');
SELECT public.t_assert(public.booking_pro_card(:'b1')->>'phone' IS NULL, 'pro phone hidden after close');
RESET ROLE;
SELECT public.t_assert((SELECT jobs_completed FROM public.pros WHERE id = :'p1') = 1, 'jobs_completed incremented');

-- Customer cancel; then pro claims b3 now that b1 is done.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :pro1, false);
SELECT public.claim_booking(:'b3');
SELECT set_config('request.jwt.claim.sub', :cus1, false);
SELECT public.transition_booking(:'b2', 'cancelled', 'Fixed it myself');
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = :'b2') = 'cancelled', 'b2 cancelled');

-- Suspension returns assigned jobs to the pool.
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.review_pro(:'p1', 'suspend', 'Paperwork review');
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = :'b3') = 'open' AND (SELECT pro_id FROM public.bookings WHERE id = :'b3') IS NULL, 'suspension reopens jobs');
SELECT public.review_pro(:'p1', 'reinstate');
RESET ROLE;

-- Sweeper: service_role only; flags old unclaimed jobs.
UPDATE public.bookings SET created_at = now() - interval '1 hour' WHERE id = :'b3';
SET ROLE authenticated;
SELECT public.t_expect('SELECT public.tt_sweep_jobs()', '42501', 'authenticated runs sweeper');
RESET ROLE;
SET ROLE service_role;
SELECT public.t_assert((public.tt_sweep_jobs()->>'unclaimed_flagged')::int = 1, 'sweeper flags b3');
SELECT public.t_assert((public.tt_sweep_jobs()->>'unclaimed_flagged')::int = 0, 'sweeper is idempotent');
RESET ROLE;
\echo '  marketplace flow: ok'
