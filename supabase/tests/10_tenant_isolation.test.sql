-- Multi-tenant & role isolation tests (spec §23 "Multi-tenant security").
-- Runs as superuser; switches to the `authenticated` role with a JWT subject
-- to exercise RLS exactly as PostgREST would.

\set ON_ERROR_STOP 1
SET client_min_messages = warning;

CREATE SCHEMA IF NOT EXISTS tests;
CREATE OR REPLACE FUNCTION tests.assert(p_cond boolean, p_msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_cond IS NOT TRUE THEN RAISE EXCEPTION 'ASSERTION FAILED: %', p_msg; END IF;
END $$;
GRANT USAGE ON SCHEMA tests TO authenticated, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated, anon;

-- Fixed ids so assertions are readable.
\set platform '''00000000-0000-0000-0000-0000000000a1'''
\set a_admin  '''00000000-0000-0000-0000-0000000000b1'''
\set a_res    '''00000000-0000-0000-0000-0000000000b2'''
\set a_res2   '''00000000-0000-0000-0000-0000000000b3'''
\set a_tech   '''00000000-0000-0000-0000-0000000000b4'''
\set a_tech2  '''00000000-0000-0000-0000-0000000000b5'''
\set a_unver  '''00000000-0000-0000-0000-0000000000b6'''
\set a_help   '''00000000-0000-0000-0000-0000000000b7'''
\set b_admin  '''00000000-0000-0000-0000-0000000000c1'''

-- ---------------------------------------------------------------------------
-- Bootstrap users
-- ---------------------------------------------------------------------------
INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
  (:platform, 'owner@tt.test', now()),
  (:a_admin, 'admin-a@tt.test', now()),
  (:b_admin, 'admin-b@tt.test', now()),
  (:a_help, 'help-a@tt.test', now());
INSERT INTO public.platform_admins(user_id) VALUES (:platform);

SELECT tests.assert((SELECT count(*) FROM public.profiles) = 4, 'profiles auto-created');

-- Platform admin creates two societies.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :platform, false);
SELECT public.platform_create_society('Green Valley Residency', 'GVR', 'Pune') AS gvr \gset
SELECT public.platform_create_society('Sunrise Heights', 'SRH', 'Pune') AS srh \gset
SELECT public.platform_add_society_admin(:'gvr', :a_admin);
SELECT public.platform_add_society_admin(:'srh', :b_admin);
RESET ROLE;

SELECT tests.assert((SELECT count(*) FROM public.roles WHERE society_id = :'gvr') = 4, 'roles seeded per society');
SELECT tests.assert((SELECT count(*) FROM public.service_categories WHERE society_id = :'gvr') = 8, 'catalogue seeded');
SELECT tests.assert((SELECT count(*) FROM public.society_settings WHERE society_id = :'gvr') = 1, 'settings seeded');
SELECT tests.assert(
  (SELECT count(*) FROM public.service_subcategories s JOIN public.service_categories c ON c.id = s.category_id
   WHERE c.society_id = :'gvr' AND c.slug = 'electrician') = 7, 'electrician subcategories seeded incl. Other');
SELECT tests.assert(public.tt_next_reference(:'gvr', 'booking') ~ '^GVR-[0-9]{4}-0001$', 'reference format');

-- Admin A grants helpdesk role to a helpdesk user (as superuser for brevity).
SELECT public.tt_grant_role(:'gvr', :a_help, 'helpdesk');

-- ---------------------------------------------------------------------------
-- Admin A configures structure and roster
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :a_admin, false);
SELECT tests.assert(public.has_permission(:'gvr', 'structure.manage'), 'admin A has structure.manage in A');
SELECT tests.assert(NOT public.has_permission(:'srh', 'structure.manage'), 'admin A has nothing in B');

INSERT INTO public.buildings(society_id, name) VALUES (:'gvr', 'Tower A') RETURNING id AS tower_a \gset
INSERT INTO public.floors(society_id, building_id, level, label) VALUES (:'gvr', :'tower_a', 3, '3rd floor') RETURNING id AS floor3 \gset
INSERT INTO public.apartments(society_id, building_id, floor_id, number) VALUES (:'gvr', :'tower_a', :'floor3', 'A-301') RETURNING id AS apt1 \gset
INSERT INTO public.apartments(society_id, building_id, floor_id, number) VALUES (:'gvr', :'tower_a', :'floor3', 'A-302') RETURNING id AS apt2 \gset
INSERT INTO public.apartment_residents(society_id, apartment_id, full_name, email, occupancy, is_primary)
  VALUES (:'gvr', :'apt1', 'Riya Sharma', 'riya@tt.test', 'owner', true);
INSERT INTO public.apartment_residents(society_id, apartment_id, full_name, email, occupancy)
  VALUES (:'gvr', :'apt2', 'Kabir Mehta', 'kabir@tt.test', 'tenant');
INSERT INTO public.apartment_residents(society_id, apartment_id, full_name, email, occupancy)
  VALUES (:'gvr', :'apt2', 'Unverified Person', 'unverified@tt.test', 'family_member');
SELECT id AS electrician FROM public.service_categories WHERE society_id = :'gvr' AND slug = 'electrician' \gset
INSERT INTO public.technicians(society_id, kind, full_name, phone) VALUES (:'gvr', 'staff', 'Suresh Patil', '+919800000001') RETURNING id AS tech1 \gset
INSERT INTO public.technicians(society_id, kind, full_name, phone) VALUES (:'gvr', 'staff', 'Imran Shaikh', '+919800000002') RETURNING id AS tech2 \gset
INSERT INTO public.technician_skills(technician_id, category_id, society_id) VALUES (:'tech1', :'electrician', :'gvr');

-- Duplicate roster entry for the same flat is rejected.
DO $$ BEGIN
  INSERT INTO public.apartment_residents(society_id, apartment_id, full_name, email)
  SELECT society_id, apartment_id, 'Dup', 'riya@tt.test' FROM public.apartment_residents WHERE email = 'riya@tt.test';
  RAISE EXCEPTION 'ASSERTION FAILED: duplicate resident accepted';
EXCEPTION WHEN unique_violation THEN NULL; END $$;

-- Admin cannot change society status (platform-only) — column grant blocks it.
DO $$ BEGIN
  UPDATE public.societies SET status = 'suspended';
  RAISE EXCEPTION 'ASSERTION FAILED: admin changed society status';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
-- ...but can edit the profile of own society, and not of the other.
UPDATE public.societies SET city = 'Pune East' WHERE id = :'gvr';
UPDATE public.societies SET city = 'Hacked' WHERE id = :'srh';
-- Admin cannot call platform functions.
DO $$ BEGIN
  PERFORM public.platform_create_society('Rogue', 'ROGUE');
  RAISE EXCEPTION 'ASSERTION FAILED: admin created a society';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  PERFORM public.platform_overview();
  RAISE EXCEPTION 'ASSERTION FAILED: admin read platform overview';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;
SELECT tests.assert((SELECT city FROM public.societies WHERE id = :'gvr') = 'Pune East', 'admin A updated own society');
SELECT tests.assert((SELECT city FROM public.societies WHERE id = :'srh') = 'Pune', 'admin A could not update society B');

-- ---------------------------------------------------------------------------
-- Roster linking: verified identifiers link, unverified ones do not
-- ---------------------------------------------------------------------------
INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (:a_res, 'riya@tt.test', now());
INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (:a_res2, 'kabir@tt.test', now());
INSERT INTO auth.users(id, email) VALUES (:a_unver, 'unverified@tt.test');
INSERT INTO auth.users(id, phone, phone_confirmed_at) VALUES (:a_tech, '919800000001', now());
INSERT INTO auth.users(id, phone, phone_confirmed_at) VALUES (:a_tech2, '919800000002', now());

SELECT tests.assert((SELECT member_id IS NOT NULL FROM public.apartment_residents WHERE email = 'riya@tt.test'), 'verified resident linked');
SELECT tests.assert((SELECT member_id IS NULL FROM public.apartment_residents WHERE email = 'unverified@tt.test'), 'unverified email NOT linked');
SELECT tests.assert((SELECT member_id IS NOT NULL FROM public.technicians WHERE id = :'tech1'), 'technician linked by verified phone');
UPDATE auth.users SET email_confirmed_at = now() WHERE id = :a_unver;
SELECT tests.assert((SELECT member_id IS NOT NULL FROM public.apartment_residents WHERE email = 'unverified@tt.test'), 'linked after verification');

-- A booking for Riya (bookings are created by RPC in later phases; insert directly here).
INSERT INTO public.bookings(society_id, reference, apartment_id, resident_member_id, category_id, description)
SELECT :'gvr', public.tt_next_reference(:'gvr', 'booking'), :'apt1', ar.member_id, :'electrician', 'Switchboard sparks when used'
FROM public.apartment_residents ar WHERE ar.email = 'riya@tt.test'
RETURNING id AS booking1 \gset

-- ---------------------------------------------------------------------------
-- Resident visibility
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :a_res, false);
SELECT tests.assert((SELECT count(*) FROM public.bookings) = 1, 'resident sees own booking');
SELECT tests.assert((SELECT count(*) FROM public.apartment_residents) = 1, 'resident sees only own household roster');
SELECT tests.assert((SELECT count(*) FROM public.societies) = 1, 'resident sees only own society');
SELECT tests.assert((SELECT count(*) FROM public.technicians) = 0, 'resident sees no technicians before assignment');
SELECT tests.assert((SELECT count(*) FROM public.profiles) = 1, 'resident sees only own profile');
SELECT tests.assert((SELECT count(*) FROM public.service_categories) = 8, 'resident sees catalogue');
SELECT tests.assert(public.has_permission(:'gvr', 'bookings.create'), 'resident can create bookings');
SELECT tests.assert(NOT public.has_permission(:'gvr', 'bookings.view_all'), 'resident cannot view all bookings');
DO $$ BEGIN
  INSERT INTO public.buildings(society_id, name) SELECT id, 'Rogue tower' FROM public.societies LIMIT 1;
  RAISE EXCEPTION 'ASSERTION FAILED: resident created a building';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  UPDATE public.bookings SET status = 'closed';
  RAISE EXCEPTION 'ASSERTION FAILED: resident updated booking directly';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT tests.assert((SELECT (my_context()->'memberships'->0->'roles') = '["resident"]'::jsonb), 'my_context roles');

-- Other flat in the same society cannot see Riya's booking.
SELECT set_config('request.jwt.claim.sub', :a_res2, false);
SELECT tests.assert((SELECT count(*) FROM public.bookings) = 0, 'other resident cannot see booking');
SELECT tests.assert((SELECT count(*) FROM public.apartment_residents) = 2, 'household of A-302 sees both of its members only');

-- ---------------------------------------------------------------------------
-- Technician visibility: only assigned jobs
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', :a_tech, false);
SELECT tests.assert((SELECT count(*) FROM public.bookings) = 0, 'technician cannot see unassigned job');
SELECT tests.assert((SELECT count(*) FROM public.technicians) = 1, 'technician sees only self');
RESET ROLE;

INSERT INTO public.booking_assignments(society_id, booking_id, technician_id, slot, status)
VALUES (:'gvr', :'booking1', :'tech1', tstzrange('2026-12-24 10:00+05:30', '2026-12-24 12:00+05:30'), 'pending');
UPDATE public.bookings SET technician_id = :'tech1', status = 'assigned' WHERE id = :'booking1';

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :a_tech, false);
SELECT tests.assert((SELECT count(*) FROM public.bookings) = 1, 'assigned technician sees job');
SELECT tests.assert((SELECT count(*) FROM public.profiles WHERE email = 'riya@tt.test') = 1, 'assigned technician sees resident contact');
SELECT tests.assert((SELECT count(*) FROM public.payments) = 0, 'technician sees no payments');
SELECT tests.assert((SELECT count(*) FROM public.apartment_residents) = 0, 'technician cannot browse resident roster');
SELECT set_config('request.jwt.claim.sub', :a_tech2, false);
SELECT tests.assert((SELECT count(*) FROM public.bookings) = 0, 'other technician cannot see the job');
SELECT tests.assert((SELECT count(*) FROM public.booking_assignments) = 0, 'other technician cannot see the assignment');
SELECT set_config('request.jwt.claim.sub', :a_res, false);
SELECT tests.assert((SELECT count(*) FROM public.technicians) = 1, 'resident sees assigned technician');
RESET ROLE;

-- Double booking a technician into an overlapping slot is rejected.
INSERT INTO public.bookings(society_id, reference, apartment_id, resident_member_id, category_id, description)
SELECT :'gvr', public.tt_next_reference(:'gvr', 'booking'), :'apt2', ar.member_id, :'electrician', 'Fan making noise'
FROM public.apartment_residents ar WHERE ar.email = 'kabir@tt.test'
RETURNING id AS booking2 \gset
DO $$ BEGIN
  INSERT INTO public.booking_assignments(society_id, booking_id, technician_id, slot)
  SELECT society_id, id, technician_id_x, tstzrange('2026-12-24 11:00+05:30', '2026-12-24 13:00+05:30')
  FROM public.bookings, (SELECT id AS technician_id_x FROM public.technicians WHERE full_name = 'Suresh Patil') t
  WHERE description = 'Fan making noise';
  RAISE EXCEPTION 'ASSERTION FAILED: overlapping assignment accepted';
EXCEPTION WHEN exclusion_violation THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- Cross-tenant: admin B sees nothing of A
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :b_admin, false);
SELECT tests.assert((SELECT count(*) FROM public.bookings) = 0, 'admin B sees no A bookings');
SELECT tests.assert((SELECT count(*) FROM public.apartments) = 0, 'admin B sees no A apartments');
SELECT tests.assert((SELECT count(*) FROM public.apartment_residents) = 0, 'admin B sees no A residents');
SELECT tests.assert((SELECT count(*) FROM public.technicians) = 0, 'admin B sees no A technicians');
SELECT tests.assert((SELECT count(*) FROM public.societies) = 1, 'admin B sees only B');
SELECT tests.assert((SELECT count(*) FROM public.profiles) = 1, 'admin B sees only own profile');
SELECT tests.assert((SELECT count(*) FROM public.audit_logs WHERE society_id = :'gvr') = 0, 'admin B sees no A audit');
DO $$ BEGIN
  INSERT INTO public.buildings(society_id, name) VALUES ('00000000-0000-0000-0000-000000000000', 'x');
  RAISE EXCEPTION 'ASSERTION FAILED: insert into foreign society';
EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END $$;
INSERT INTO public.buildings(society_id, name) SELECT id, 'B Tower 1' FROM public.societies WHERE code = 'SRH';
DELETE FROM public.apartments; -- RLS: affects 0 rows of A
RESET ROLE;
SELECT tests.assert((SELECT count(*) FROM public.apartments WHERE society_id = :'gvr') = 2, 'admin B could not delete A apartments');

-- Cross-society reference rejected even for privileged writes.
DO $$ BEGIN
  INSERT INTO public.apartments(society_id, building_id, number)
  SELECT s.id, b.id, 'X-1' FROM public.societies s, public.buildings b WHERE s.code = 'SRH' AND b.name = 'Tower A';
  RAISE EXCEPTION 'ASSERTION FAILED: cross-society apartment accepted';
EXCEPTION WHEN check_violation THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- Helpdesk: sees bookings, cannot manage pricing or structure
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :a_help, false);
SELECT tests.assert((SELECT count(*) FROM public.bookings) = 2, 'helpdesk sees all society bookings');
SELECT tests.assert(NOT public.has_permission(:'gvr', 'pricing.manage'), 'helpdesk lacks pricing.manage');
DO $$ BEGIN
  INSERT INTO public.service_pricing(society_id, category_id, pricing_type, amount)
  SELECT society_id, id, 'fixed', 99 FROM public.service_categories WHERE slug = 'plumber' LIMIT 1;
  RAISE EXCEPTION 'ASSERTION FAILED: helpdesk wrote pricing';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- anon gets nothing
-- ---------------------------------------------------------------------------
SET ROLE anon;
DO $$ BEGIN
  PERFORM 1 FROM public.bookings;
  RAISE EXCEPTION 'ASSERTION FAILED: anon read bookings';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  PERFORM public.my_context();
  RAISE EXCEPTION 'ASSERTION FAILED: anon called my_context';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Last administrator cannot be removed; suspended society locks members out
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  DELETE FROM public.user_roles ur USING public.roles r
  WHERE r.id = ur.role_id AND r.key = 'society_admin' AND ur.society_id = (SELECT id FROM public.societies WHERE code = 'GVR');
  RAISE EXCEPTION 'ASSERTION FAILED: last admin removed';
EXCEPTION WHEN check_violation THEN NULL; END $$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :platform, false);
SELECT public.platform_set_society_status(:'gvr', 'suspended', 'test');
SELECT set_config('request.jwt.claim.sub', :a_res, false);
SELECT tests.assert((SELECT count(*) FROM public.bookings) = 0, 'suspended society hides bookings');
SELECT tests.assert(jsonb_array_length(my_context()->'memberships') = 0, 'suspended society not in context');
RESET ROLE;

-- Append-only history
DO $$ BEGIN
  UPDATE public.audit_logs SET action = 'x';
  RAISE EXCEPTION 'ASSERTION FAILED: audit log mutated';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;

-- Deleting a whole society cascades cleanly (last-admin guard does not block it).
DELETE FROM public.societies WHERE code = 'SRH';
SELECT tests.assert(NOT EXISTS (SELECT 1 FROM public.societies WHERE code = 'SRH'), 'society deleted');

\echo '  tenant isolation: OK'
