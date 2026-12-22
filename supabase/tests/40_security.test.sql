-- Regression tests for the December 2026 audit findings.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set own  '''40000000-0000-0000-0000-000000000001'''
\set mgr  '''40000000-0000-0000-0000-000000000002'''
\set oth  '''40000000-0000-0000-0000-000000000003'''
\set dup  '''40000000-0000-0000-0000-000000000004'''
INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (:own, 'own@tt.test', now()), (:mgr, 'mgr@tt.test', now()), (:oth, 'oth@tt.test', now()), (:dup, 'dup@tt.test', now());

-- Every function anyone without a session can run. Add here only on purpose.
SELECT public.t_assert(x IS NULL, 'unexpected anon-executable functions: ' || x) FROM (
  SELECT string_agg(p.proname, ', ') AS x FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND has_function_privilege('anon', p.oid, 'EXECUTE') AND p.proname NOT LIKE 't\_%'
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
    AND p.prosecdef AND p.proname NOT IN ('check_pincode', 'served_areas', 'visit_charge', 'tt_price_for')) q;
SELECT public.t_assert(x IS NULL, 'internal functions callable by signed-in users: ' || x) FROM (
  SELECT string_agg(p.proname, ', ') AS x FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef AND p.proname LIKE 'tt\_%' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND p.proname NOT IN ('tt_price_for', 'tt_tz', 'tt_local_ts')) q;
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosecdef
  AND NOT coalesce(array_to_string(p.proconfig, ','), '') LIKE '%search_path%'), 'definer function without a pinned search_path');
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity), 'table without RLS');
SET ROLE anon;
SELECT public.t_expect('SELECT public.tt_audit(''x'', ''x'', NULL)', '42501', 'anon forges audit entry');
SELECT public.t_expect('SELECT public.tt_finish_delivery(NULL, ''sent'', NULL, NULL, NULL)', '42501', 'anon finishes delivery');
SELECT public.t_expect('SELECT * FROM public.visit_fee_config', '42501', 'anon reads the split');
RESET ROLE;

-- staff.manage cannot be turned into more than the holder already has.
INSERT INTO public.staff_members(user_id) VALUES (:mgr), (:oth);
INSERT INTO public.roles(key, name) VALUES ('hr_t', 'HR test'), ('small_t', 'Small test');
INSERT INTO public.role_permissions SELECT id, 'staff.manage' FROM public.roles WHERE key = 'hr_t';
INSERT INTO public.role_permissions SELECT id, 'audit.view' FROM public.roles WHERE key = 'hr_t';
INSERT INTO public.role_permissions SELECT id, 'audit.view' FROM public.roles WHERE key = 'small_t';
INSERT INTO public.staff_roles(user_id, role_id) SELECT :mgr, id FROM public.roles WHERE key = 'hr_t';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :mgr, false);
SELECT public.t_expect(format('INSERT INTO public.staff_roles(user_id, role_id) SELECT %L, id FROM public.roles WHERE key = ''super_admin''', :oth), '42501', 'manager grants super admin');
SELECT public.t_expect(format('INSERT INTO public.staff_roles(user_id, role_id) SELECT %L, id FROM public.roles WHERE key = ''finance''', :oth), '42501', 'manager grants a role above own');
SELECT public.t_expect('INSERT INTO public.role_permissions SELECT id, ''payments.refund'' FROM public.roles WHERE key = ''hr_t''', '42501', 'manager widens own role');
SELECT public.t_expect('INSERT INTO public.role_permissions SELECT id, ''payments.refund'' FROM public.roles WHERE key = ''small_t''', '42501', 'manager gives a permission they lack');
INSERT INTO public.staff_roles(user_id, role_id) SELECT :oth, id FROM public.roles WHERE key = 'small_t';
UPDATE public.staff_members SET is_active = false WHERE user_id = '10000000-0000-0000-0000-000000000001';
RESET ROLE;
SELECT public.t_assert((SELECT is_active FROM public.staff_members WHERE user_id = '10000000-0000-0000-0000-000000000001'), 'manager cannot switch off a super admin');

-- Phone counts as verified only once Supabase Auth confirmed it.
UPDATE auth.users SET phone = '919870000001' WHERE id = :own;
SELECT public.t_assert((SELECT phone_verified_at IS NULL FROM public.profiles WHERE id = :own), 'unconfirmed phone is not verified');
UPDATE auth.users SET phone_confirmed_at = now() WHERE id = :own;
SELECT public.t_assert((SELECT phone_verified_at IS NOT NULL FROM public.profiles WHERE id = :own), 'confirmed phone is verified');
UPDATE auth.users SET phone = '919870000099', phone_confirmed_at = NULL WHERE id = :own;
SELECT public.t_assert((SELECT phone_verified_at IS NULL FROM public.profiles WHERE id = :own), 'changing the phone drops verification');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :own, false);
SELECT public.t_expect('UPDATE public.profiles SET phone_verified_at = now()', '42501', 'user verifies own phone');

-- A Pro cannot take a job they posted.
SELECT id AS elec FROM public.service_categories WHERE slug = 'electrician' \gset
SELECT id AS other FROM public.service_subcategories WHERE category_id = :'elec' AND is_other LIMIT 1 \gset
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 3) AS d3 \gset
SELECT public.save_pro_profile('Own Pro', '+919870000001', NULL, 3, ARRAY[:'elec']::uuid[], 'Camp', '411001', 18.5196, 73.8553, 10, NULL, 'own@upi') AS op \gset
RESET ROLE; UPDATE public.pros SET status = 'approved', approved_by = :mgr, availability = 'available' WHERE id = :'op'; SET ROLE authenticated;
SELECT public.save_address(NULL, 'Home', 'Own', '+919870000001', '1 Own Rd', NULL, NULL, 'Camp', 'Pune', 'MH', '411001', 18.5196, 73.8553, 'gps') AS oa \gset

-- "Something else": quotation only, real description, price never the list price.
SELECT public.t_expect(format('SELECT public.create_booking(%L, %L, %L, ''help me'', ''normal'', %L, ''10:00'', NULL, 50)', :'oa', :'elec', :'other', :'d3'), 'P0001', 'custom request too short');
SELECT public.t_expect(format('SELECT public.create_booking(%L, %L, %L, ''Doorbell camera needs wiring'', ''normal'', %L, ''10:00'')', :'oa', :'elec', :'other', :'d3'), 'P0001', 'visit charge not accepted');
SELECT public.t_expect(format('SELECT public.create_booking(%L, %L, %L, ''Doorbell camera needs wiring'', ''normal'', %L, ''10:00'', NULL, 5)', :'oa', :'elec', :'other', :'d3'), 'P0001', 'visit charge tampered');
SELECT public.create_booking(:'oa', :'elec', :'other', 'Doorbell camera needs wiring', 'normal', :'d3', '10:00', '44444444-4444-4444-4444-444444444444', 50) AS o1 \gset
SELECT public.t_assert((SELECT pricing_type = 'quotation' AND base_amount = 0 AND visit_fee = 50 FROM public.bookings WHERE id = (:'o1'::jsonb->>'id')::uuid), 'custom request is quote-only');
SELECT public.t_assert(public.create_booking(:'oa', :'elec', :'other', 'Doorbell camera needs wiring', 'normal', :'d3', '10:00', '44444444-4444-4444-4444-444444444444', 50)->>'id' = :'o1'::jsonb->>'id', 'retry returns the same booking');
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.open_jobs() WHERE id = (:'o1'::jsonb->>'id')::uuid), 'own job hidden from own pool');
SELECT public.t_expect(format('SELECT public.claim_booking(%L)', :'o1'::jsonb->>'id'), 'P0001', 'claim own job');
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', false);
SELECT public.t_expect(format('SELECT public.assign_booking(%L, %L)', :'o1'::jsonb->>'id', :'op'), 'P0001', 'staff assigns own job');

-- Re-verification, deactivation.
SELECT set_config('request.jwt.claim.sub', :own, false);
SELECT public.save_pro_profile('Own Pro', '+919870000001', 'New bio', 4, ARRAY[:'elec']::uuid[], 'Camp', '411001', 18.5196, 73.8553, 10, NULL, 'own@upi');
SELECT public.t_assert((SELECT status FROM public.pros WHERE id = :'op') = 'approved', 'ordinary edit keeps verification');
SELECT public.save_pro_profile('Someone Else', '+919870000001', 'New bio', 4, ARRAY[:'elec']::uuid[], 'Camp', '411001', 18.5196, 73.8553, 10, NULL, 'own@upi');
SELECT public.t_assert((SELECT status FROM public.pros WHERE id = :'op') = 'pending', 'name change needs a new check');
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', false);
SELECT public.review_pro(:'op', 'deactivate', 'Left the platform');
SELECT set_config('request.jwt.claim.sub', :own, false);
SELECT public.t_expect(format('SELECT public.save_pro_profile(''Own Pro'', ''+919870000001'', NULL, 4, ARRAY[%L]::uuid[], ''Camp'', ''411001'', NULL, NULL, 10, NULL, ''own@upi'')', :'elec'), 'P0001', 'deactivated pro edits profile');
SELECT public.t_expect('SELECT public.submit_pro_application()', 'P0001', 'deactivated pro resubmits');
RESET ROLE;

-- Why an earlier Pro gave a job up is for staff only.
INSERT INTO public.booking_status_history(booking_id, to_status, event, note, customer_visible)
  SELECT id, status, 'release_reason', 'staff only', false FROM public.bookings WHERE pro_id IS NOT NULL;
SELECT p.user_id AS hp FROM public.bookings b JOIN public.pros p ON p.id = b.pro_id WHERE p.user_id IS NOT NULL LIMIT 1 \gset
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', :'hp', false);
SELECT public.t_assert((SELECT count(*) FROM public.booking_status_history) > 0, 'pro reads own job history');
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.booking_status_history WHERE note = 'staff only'), 'pro cannot read staff-only history');
RESET ROLE;
\echo '  audit regressions: ok'
