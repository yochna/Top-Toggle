-- Simple jobs approved without our team (20261231002100).
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set own '''99400000-0000-0000-0000-000000000001'''
\set cus '''99400000-0000-0000-0000-000000000002'''
\set pro '''99400000-0000-0000-0000-000000000003'''
SELECT public.t_assert(NOT (SELECT auto_approve FROM public.app_settings), 'off until somebody turns it on');
SELECT public.t_assert(NOT has_function_privilege(r, f, 'EXECUTE'), r || ' can''t call ' || f) FROM unnest(ARRAY['anon', 'authenticated']) r,
  unnest(ARRAY['public.tt_auto_ok(uuid,uuid,text)', 'public.tt_try_auto_approve(uuid)', 'public.tt_give_booking(uuid,uuid,text,boolean)', 'public.tt_auto_assign(uuid,text,boolean)', 'public.tt_auto_assign(uuid,text)', 'public.assign_booking(uuid,uuid,text)']) f;
SELECT public.t_assert(NOT has_function_privilege('anon', 'public.may_auto_approve(uuid,text)', 'EXECUTE'), 'a visitor can''t ask either');

INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x.id::uuid, x.mail, now() FROM (VALUES (:own, 'own@ap.test'), (:cus, 'cus@ap.test'), (:pro, 'pro@ap.test')) x(id, mail);
INSERT INTO public.staff_members(user_id) VALUES (:own);
INSERT INTO public.staff_roles(user_id, role_id) SELECT :own, id FROM public.roles WHERE key = 'super_admin';
INSERT INTO public.service_areas(pincode, area_name, city) VALUES ('411099', 'Quick', 'Pune') ON CONFLICT DO NOTHING;
SELECT id AS cat FROM public.service_categories WHERE slug = 'plumber' \gset
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 11) AS d \gset
INSERT INTO public.service_subcategories(category_id, name) VALUES (:'cat', 'Quick tap') RETURNING id AS tap \gset
INSERT INTO public.service_subcategories(category_id, name) VALUES (:'cat', 'Quick visit') RETURNING id AS quote \gset
INSERT INTO public.service_subcategories(category_id, name) VALUES (:'cat', 'Quick shower') RETURNING id AS shower \gset
INSERT INTO public.service_pricing(category_id, subcategory_id, pricing_type, amount) VALUES (:'cat', :'tap', 'fixed', 199), (:'cat', :'shower', 'fixed', 199), (:'cat', :'quote', 'inspection', 199);
INSERT INTO public.society(name, area, city, pincode, is_active) VALUES ('Quick One', 'Quick', 'Pune', '411099', true) RETURNING id AS s1 \gset
INSERT INTO public.pros(user_id, full_name, phone, base_pincode, status, availability) VALUES (:pro, 'Quick Pro', '+919899400001', '411099', 'approved', 'available') RETURNING id AS p1 \gset
INSERT INTO public.pro_skills(pro_id, category_id) VALUES (:'p1', :'cat');
INSERT INTO public.pro_documents(pro_id, kind, storage_path, mime_type, size_bytes, state) VALUES (:'p1', 'id_proof', :'p1' || '/id.jpg', 'image/jpeg', 1, 'verified');
INSERT INTO public.society_pros(society_id, pro_id, status, decided_at) VALUES (:'s1', :'p1', 'approved', now()) RETURNING id AS m1 \gset
INSERT INTO public.society_pro_checks(membership_id, item_key, state) SELECT :'m1', key, 'verified' FROM public.verification_items;
SELECT public.t_as(:cus);
SELECT public.save_address(NULL, 'Home', 'Ana', '+919899400011', '', NULL, NULL, 'Quick', 'Pune', 'MH', '411099', NULL, NULL, 'none', true, '1', 'Quick One', :'s1') AS a \gset

-- Books, and says what became of it. Each call is undone by the caller.
CREATE FUNCTION pg_temp.ask(p_address uuid, p_cat uuid, p_issue uuid, p_day date, p_society uuid, p_slot time DEFAULT '10:00', p_text text DEFAULT 'The kitchen tap keeps dripping', p_urgent boolean DEFAULT false) RETURNS uuid LANGUAGE sql AS $$
  SELECT (public.t_book(p_address, p_cat, p_issue, p_text, CASE WHEN p_urgent THEN 'emergency'::public.booking_priority ELSE 'normal' END, CASE WHEN NOT p_urgent THEN p_day END, CASE WHEN NOT p_urgent THEN p_slot END, NULL, CASE WHEN p_urgent THEN 150 ELSE 50 END, p_society)->>'id')::uuid $$;
CREATE FUNCTION pg_temp.st(p uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT status || CASE WHEN auto_approved THEN '+' ELSE '' END FROM public.bookings WHERE id = p $$;
CREATE FUNCTION pg_temp.seen(p uuid, p_event text) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT count(*) FROM public.notifications WHERE entity_id = p AND event = p_event $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

-- Who may change the rule.
SET ROLE authenticated;
SELECT public.t_as(:cus);
UPDATE public.app_settings SET auto_approve = true WHERE id;
SELECT public.t_assert(NOT (SELECT auto_approve FROM public.app_settings), 'a customer can''t turn it on');
SELECT public.t_as(:own);
SELECT public.t_expect('UPDATE public.app_settings SET auto_approve_max = 0 WHERE id', '23514', 'a limit of nothing');
UPDATE public.app_settings SET auto_approve = true, auto_approve_max = 200, auto_approve_known_only = false, auto_approve_issues = ARRAY[:'tap', :'shower', :'quote']::uuid[] WHERE id;
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.audit_logs WHERE entity = 'app_settings' AND details::text LIKE '%auto_approve%'), 'and it is written down who did');

-- The good case.
SELECT public.t_as(:cus);
SELECT public.t_assert(public.may_auto_approve(:'tap', 'The kitchen tap keeps dripping'), 'the form may promise it');
BEGIN;
SELECT pg_temp.ask(:'a', :'cat', :'tap', :'d', :'s1') AS b \gset
SELECT public.t_assert(pg_temp.st(:'b') = 'assigned+', 'approved at once: ' || pg_temp.st(:'b'));
SELECT public.t_assert((SELECT pro_id = :'p1' AND assigned_by IS NULL AND approved_at IS NOT NULL AND visit_payment_status = 'due' FROM public.bookings WHERE id = :'b'), 'a cleared Pro, and the visit charge is still due');
SELECT public.t_assert(pg_temp.seen(:'b', 'booking.assigned') = 2 AND pg_temp.seen(:'b', 'booking.received') = 0 AND pg_temp.seen(:'b', 'booking.requested') = 0, 'the customer and the Pro hear it once, our team isn''t asked: ');
SELECT public.t_assert((SELECT string_agg(event, ',' ORDER BY id) LIKE 'created,auto_approved%' FROM public.booking_status_history WHERE booking_id = :'b'), 'the timeline says so');
SELECT public.t_as(:pro);
SELECT public.t_expect(format('SELECT public.transition_booking(%L, ''on_the_way'', NULL)', :'b'), 'P0001', 'the Pro sets off before it is paid');
SELECT public.t_as(:cus);
-- One unpaid visit at a time.
SELECT public.t_assert(NOT public.may_auto_approve(:'shower', 'The kitchen tap keeps dripping'), 'not while a visit is unpaid');
SELECT public.t_assert(pg_temp.st(pg_temp.ask(:'a', :'cat', :'shower', :'d', :'s1', '15:00', 'The bathroom tap drips as well')) = 'open', 'the second one waits for our team');
RESET ROLE;
SELECT public.t_assert((SELECT count(*) FROM public.audit_logs WHERE entity_id::text = :'b' AND action IN ('booking.created', 'booking.auto_approved')) = 2, 'both are in the activity log');
ROLLBACK;

-- Everything else waits for our team, exactly as before.
CREATE FUNCTION pg_temp.waits(p_what text, p_address uuid, p_cat uuid, p_issue uuid, p_day date, p_society uuid, p_text text DEFAULT 'The kitchen tap keeps dripping', p_urgent boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $$
DECLARE b uuid := pg_temp.ask(p_address, p_cat, p_issue, p_day, p_society, '10:00', p_text, p_urgent); BEGIN
  PERFORM public.t_assert(pg_temp.st(b) = 'open' AND pg_temp.seen(b, 'booking.received') = 1 AND pg_temp.seen(b, 'booking.requested') > 0, p_what || ': ' || pg_temp.st(b));
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;
SET ROLE authenticated;
SELECT public.t_as(:cus);
BEGIN; SELECT pg_temp.waits('an urgent visit', :'a', :'cat', :'tap', :'d', :'s1', 'The kitchen tap keeps dripping', true); ROLLBACK;
BEGIN; SELECT pg_temp.waits('a price set after looking', :'a', :'cat', :'quote', :'d', :'s1'); ROLLBACK;
BEGIN; SELECT pg_temp.waits('danger', :'a', :'cat', :'tap', :'d', :'s1', 'The tap gives me a SHOCK when I touch it'); ROLLBACK;
BEGIN; SELECT pg_temp.waits('another script', :'a', :'cat', :'tap', :'d', :'s1', 'नल से पानी टपक रहा है'); ROLLBACK;
RESET ROLE;
CREATE FUNCTION pg_temp.with(p_sql text, p_what text, p_address uuid, p_cat uuid, p_issue uuid, p_day date, p_society uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  EXECUTE p_sql; PERFORM public.t_as('99400000-0000-0000-0000-000000000002'); PERFORM pg_temp.waits(p_what, p_address, p_cat, p_issue, p_day, p_society); END $$;
BEGIN; SELECT pg_temp.with('UPDATE public.app_settings SET auto_approve = false', 'switched off', :'a', :'cat', :'tap', :'d', :'s1'); ROLLBACK;
BEGIN; SELECT pg_temp.with('UPDATE public.app_settings SET auto_approve_max = 198', 'over the limit', :'a', :'cat', :'tap', :'d', :'s1'); ROLLBACK;
BEGIN; SELECT pg_temp.with('UPDATE public.app_settings SET auto_approve_issues = ''{}''', 'a problem nobody picked', :'a', :'cat', :'tap', :'d', :'s1'); ROLLBACK;
BEGIN; SELECT pg_temp.with('UPDATE public.app_settings SET auto_approve_known_only = true', 'a first booking', :'a', :'cat', :'tap', :'d', :'s1'); ROLLBACK;
BEGIN; SELECT pg_temp.with('UPDATE public.pros SET availability = ''off_duty'' WHERE id = ' || quote_literal(:'p1'), 'no Pro free', :'a', :'cat', :'tap', :'d', :'s1'); ROLLBACK;
BEGIN; SELECT pg_temp.with('UPDATE public.society_pros SET status = ''suspended'' WHERE id = ' || quote_literal(:'m1'), 'the society took its approval back', :'a', :'cat', :'tap', :'d', :'s1'); ROLLBACK;
BEGIN; SELECT pg_temp.with('INSERT INTO public.staff_members(user_id) VALUES (''99400000-0000-0000-0000-000000000002'')', 'our own team''s booking', :'a', :'cat', :'tap', :'d', :'s1'); ROLLBACK;
-- Even a fault while approving leaves the request safe with our team.
BEGIN; SELECT pg_temp.with('CREATE OR REPLACE FUNCTION public.tt_auto_assign(p_booking_id uuid, p_note text, p_auto boolean) RETURNS uuid LANGUAGE plpgsql AS ''BEGIN RAISE division_by_zero; END''', 'a fault', :'a', :'cat', :'tap', :'d', :'s1'); ROLLBACK;

-- A known customer, then a new time: our team decides again.
BEGIN;
UPDATE public.app_settings SET auto_approve_known_only = true;
SET LOCAL session_replication_role = replica;
INSERT INTO public.bookings(reference, customer_id, address_id, address, pincode, category_id, description, status, preferred_start, preferred_end, visit_payment_status, pro_id, completed_at, closed_at)
VALUES ('QUICK-OLD', :cus, :'a', '{}', '411099', :'cat', 'an earlier job', 'closed', now() - interval '9 days', now() - interval '9 days' + interval '1 hour', 'paid', :'p1', now() - interval '9 days', now() - interval '9 days');
SET LOCAL session_replication_role = origin;
SELECT public.t_as(:cus);
SELECT pg_temp.ask(:'a', :'cat', :'tap', :'d', :'s1') AS b \gset
SELECT public.t_assert(pg_temp.st(:'b') = 'assigned+', 'a customer we know');
SELECT public.t_as(:own);
SELECT public.t_refuse(format('SELECT public.approve_booking(%L)', :'b'), 'not waiting', 'our team approves it a second time');
SELECT public.t_assert(public.report_summary((now() - interval '1 day')::date, (now() + interval '1 day')::date)::text ~ '"auto_approved": 1', 'the report counts it by itself');
SELECT public.reschedule_booking(:'b', :'d', '15:00', 'The customer called');
SELECT public.t_assert(pg_temp.st(:'b') = 'open', 'a new time goes back to our team: ' || pg_temp.st(:'b'));
ROLLBACK;
SELECT public.t_as(NULL);
UPDATE public.app_settings SET auto_approve = false, auto_approve_issues = '{}', auto_approve_max = 500, auto_approve_known_only = true;
UPDATE public.pros SET availability = 'off_duty' WHERE id = :'p1';
