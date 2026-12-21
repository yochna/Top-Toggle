-- Roster ↔ access sync (Phase 2): immediate linking of verified accounts,
-- revocation on move-out / deactivation, staff role management.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

\set p_admin '''00000000-0000-0000-0000-0000000000d0'''
\set s_admin '''00000000-0000-0000-0000-0000000000d1'''
\set s_res   '''00000000-0000-0000-0000-0000000000d2'''
\set s_tech  '''00000000-0000-0000-0000-0000000000d3'''
\set s_staff '''00000000-0000-0000-0000-0000000000d4'''

INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
  (:p_admin, 'p2@tt.test', now()), (:s_admin, 'sa@tt.test', now()),
  (:s_res, 'early@tt.test', now()), (:s_staff, 'staff@tt.test', now());
INSERT INTO auth.users(id, phone, phone_confirmed_at) VALUES (:s_tech, '919811100001', now());
INSERT INTO public.platform_admins(user_id) VALUES (:p_admin);

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :p_admin, false);
SELECT public.platform_create_society('Lake View', 'LKV', 'Nagpur') AS lkv \gset
SELECT public.platform_add_society_admin(:'lkv', :s_admin);

SELECT set_config('request.jwt.claim.sub', :s_admin, false);
INSERT INTO public.buildings(society_id, name) VALUES (:'lkv', 'Tower L') RETURNING id AS tw \gset
INSERT INTO public.apartments(society_id, building_id, number) VALUES (:'lkv', :'tw', 'L-101') RETURNING id AS apt \gset

-- User signed up BEFORE being added to the roster: linked on insert.
INSERT INTO public.apartment_residents(society_id, apartment_id, full_name, email)
  VALUES (:'lkv', :'apt', 'Early Bird', 'early@tt.test') RETURNING id AS rr \gset
INSERT INTO public.technicians(society_id, full_name, phone) VALUES (:'lkv', 'Phone Tech', '+919811100001') RETURNING id AS tt \gset
RESET ROLE;
SELECT tests.assert((SELECT member_id IS NOT NULL FROM public.apartment_residents WHERE id = :'rr'), 'resident linked on insert');
SELECT tests.assert((SELECT member_id IS NOT NULL FROM public.technicians WHERE id = :'tt'), 'technician linked by verified phone');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :s_res, false);
SELECT tests.assert(public.has_permission(:'lkv', 'bookings.create'), 'early resident can book');
SELECT set_config('request.jwt.claim.sub', :s_tech, false);
SELECT tests.assert(public.has_permission(:'lkv', 'jobs.work'), 'tech can work jobs');

-- Move-out revokes access; membership becomes inactive.
SELECT set_config('request.jwt.claim.sub', :s_admin, false);
UPDATE public.apartment_residents SET status = 'former' WHERE id = :'rr';
UPDATE public.technicians SET is_active = false WHERE id = :'tt';
SELECT set_config('request.jwt.claim.sub', :s_res, false);
SELECT tests.assert(NOT public.has_permission(:'lkv', 'bookings.create'), 'former resident lost access');
SELECT tests.assert(NOT public.is_society_member(:'lkv'), 'former resident membership inactive');
SELECT set_config('request.jwt.claim.sub', :s_tech, false);
SELECT tests.assert(NOT public.has_permission(:'lkv', 'jobs.work'), 'deactivated tech lost access');

-- Reactivation restores it.
SELECT set_config('request.jwt.claim.sub', :s_admin, false);
UPDATE public.apartment_residents SET status = 'active' WHERE id = :'rr';
SELECT set_config('request.jwt.claim.sub', :s_res, false);
SELECT tests.assert(public.has_permission(:'lkv', 'bookings.create'), 'reactivated resident regained access');

-- Staff role management: admin grants/revokes helpdesk; residents cannot.
SELECT set_config('request.jwt.claim.sub', :s_admin, false);
SELECT public.society_set_staff_role(:'lkv', :s_staff, 'helpdesk', true);
DO $$ BEGIN
  PERFORM public.society_set_staff_role((SELECT id FROM public.societies WHERE code = 'LKV'),
    '00000000-0000-0000-0000-0000000000d4', 'resident', true);
  RAISE EXCEPTION 'ASSERTION FAILED: non-staff role granted via staff RPC';
EXCEPTION WHEN invalid_parameter_value THEN NULL; END $$;
SELECT set_config('request.jwt.claim.sub', :s_staff, false);
SELECT tests.assert(public.has_permission(:'lkv', 'bookings.view_all'), 'helpdesk granted');
DO $$ BEGIN
  PERFORM public.society_set_staff_role((SELECT id FROM public.societies WHERE code = 'LKV'),
    '00000000-0000-0000-0000-0000000000d4', 'society_admin', true);
  RAISE EXCEPTION 'ASSERTION FAILED: helpdesk escalated to admin';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT set_config('request.jwt.claim.sub', :s_admin, false);
SELECT public.society_set_staff_role(:'lkv', :s_staff, 'helpdesk', false);
-- Removing the only admin is still blocked by the last-admin guard.
DO $$ BEGIN
  PERFORM public.society_set_staff_role((SELECT id FROM public.societies WHERE code = 'LKV'),
    '00000000-0000-0000-0000-0000000000d1', 'society_admin', false);
  RAISE EXCEPTION 'ASSERTION FAILED: last admin removed';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'ASSERTION FAILED%' THEN RAISE; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub', :s_staff, false);
SELECT tests.assert(NOT public.has_permission(:'lkv', 'bookings.view_all'), 'helpdesk revoked');
RESET ROLE;

SELECT tests.assert((SELECT count(*) FROM public.audit_logs WHERE society_id = :'lkv' AND action = 'apartment_residents.update') >= 2,
  'roster changes audited');

\echo '  roster sync: OK'
