-- Our team approves, the system picks the Pro. Only a Pro approved for the
-- booking's society, free and fit for the job can get it, and nothing is
-- confirmed when there is nobody.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set own '''96000000-0000-0000-0000-000000000001'''
\set cus '''96000000-0000-0000-0000-000000000002'''
\set cu2 '''96000000-0000-0000-0000-000000000003'''
\set sup '''96000000-0000-0000-0000-000000000004'''
\set sad '''96000000-0000-0000-0000-000000000005'''
INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x.id::uuid, x.mail, now() FROM (VALUES (:own, 'own@aa.test'), (:cus, 'cus@aa.test'), (:cu2, 'cu2@aa.test'), (:sup, 'sup@aa.test'), (:sad, 'sad@aa.test')) x(id, mail);
INSERT INTO auth.users(id, email, email_confirmed_at) SELECT ('96100000-0000-0000-0000-00000000000' || i)::uuid, 'p' || i || '@aa.test', now() FROM generate_series(1, 9) i;
INSERT INTO public.staff_members(user_id) VALUES (:own), (:sup);
INSERT INTO public.staff_roles(user_id, role_id) SELECT :own, id FROM public.roles WHERE key = 'super_admin';
INSERT INTO public.staff_roles(user_id, role_id) SELECT :sup, id FROM public.roles WHERE key = 'support';
INSERT INTO public.service_areas(pincode, area_name, city) VALUES ('411096', 'Auto', 'Pune') ON CONFLICT DO NOTHING;
SELECT id AS cat FROM public.service_categories WHERE slug = 'plumber' \gset
SELECT id AS other FROM public.service_categories WHERE slug = 'electrician' \gset
UPDATE public.service_categories SET estimated_duration_minutes = 60, allow_emergency = true WHERE id = :'cat';
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 9) AS d \gset

INSERT INTO public.society(name, area, city, pincode, is_active) VALUES ('Auto One', 'Auto', 'Pune', '411096', true) RETURNING id AS s1 \gset
INSERT INTO public.society(name, area, city, pincode, is_active) VALUES ('Auto Two', 'Auto', 'Pune', '411096', true) RETURNING id AS s2 \gset
INSERT INTO public.society_admins(user_id, society_id) VALUES (:sad, :'s1');
-- A Pro in any state we like. The screens and checks that get them there have their own tests.
CREATE FUNCTION pg_temp.pro(i integer, p_society uuid, p_cat uuid, p_pin text DEFAULT '411096', p_state text DEFAULT 'approved', p_duty public.pro_availability DEFAULT 'available') RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid; m uuid;
BEGIN
  INSERT INTO public.pros(user_id, full_name, phone, base_pincode, status, availability) VALUES (('96100000-0000-0000-0000-00000000000' || i)::uuid, 'Auto ' || i, '+91989600000' || i, p_pin, 'approved', p_duty) RETURNING id INTO v;
  INSERT INTO public.pro_skills(pro_id, category_id) VALUES (v, p_cat);
  INSERT INTO public.pro_documents(pro_id, kind, storage_path, mime_type, size_bytes, state) VALUES (v, 'id_proof', v || '/id.jpg', 'image/jpeg', 1, 'verified');
  INSERT INTO public.society_pros(society_id, pro_id, status, decided_at) VALUES (p_society, v, p_state, now()) RETURNING id INTO m;
  INSERT INTO public.society_pro_checks(membership_id, item_key, state) SELECT m, key, 'verified' FROM public.verification_items;
  RETURN v;
END $$;
CREATE FUNCTION pg_temp.ask(p_user uuid, p_address uuid, p_cat uuid, p_day date, p_slot time, p_society uuid, p_urgent boolean DEFAULT false) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.t_as(p_user);
  RETURN (public.t_book(p_address, p_cat, NULL, 'Auto test ' || gen_random_uuid(), CASE WHEN p_urgent THEN 'emergency'::public.booking_priority ELSE 'normal' END,
    CASE WHEN p_urgent THEN NULL ELSE p_day END, CASE WHEN p_urgent THEN NULL ELSE p_slot END, NULL, CASE WHEN p_urgent THEN 150 ELSE 50 END, p_society)->>'id')::uuid;
END $$;
CREATE FUNCTION pg_temp.eligible(p_booking uuid) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT coalesce(string_agg(right(p.full_name, 1), '' ORDER BY e.n), 'none') FROM public.tt_eligible_pros(p_booking) WITH ORDINALITY e(id, n) JOIN public.pros p ON p.id = e.id $$;
CREATE FUNCTION pg_temp.history(p_booking uuid, p_event text) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT count(*) FROM public.booking_status_history WHERE booking_id = p_booking AND event = p_event $$;
CREATE FUNCTION pg_temp.told(p_booking uuid, p_event text, p_user uuid DEFAULT NULL) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT count(*) FROM public.notifications WHERE entity_id = p_booking AND event = p_event AND (p_user IS NULL OR user_id = p_user) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

SELECT public.t_as(:cus);
SELECT public.save_address(NULL, 'Home', 'Ana', '+919896000011', '', NULL, NULL, 'Auto', 'Pune', 'MH', '411096', NULL, NULL, 'none', true, '1', 'Auto One', :'s1') AS a \gset
SELECT public.t_as(:cu2);
SELECT public.save_address(NULL, 'Home', 'Bo', '+919896000012', '', NULL, NULL, 'Auto', 'Pune', 'MH', '411096', NULL, NULL, 'none', true, '2', 'Auto One', :'s1') AS a2 \gset

-- ---------------------------------------------------------------------------
-- Nobody yet: the request is taken, but never confirmed.
SET ROLE authenticated;
SELECT pg_temp.ask(:cus, :'a', :'cat', :'d', '10:00', :'s1') AS b \gset
SELECT public.t_assert(public.booking_outlook(:'b') = '{"ready": false}', 'the customer sees that nobody is free, and no numbers');
SELECT public.t_assert((SELECT note ~ 'No Pro approved for Auto One' AND note ~ 'not confirmed' FROM public.booking_status_history WHERE booking_id = :'b' AND event = 'no_pro'), 'and the booking''s own page says so straight away');
SELECT public.t_as(:cu2); SELECT public.t_expect(format('SELECT public.booking_outlook(%L)', :'b'), '42501', 'a stranger looks');
SELECT public.t_as(:own);
SELECT public.t_assert(public.booking_outlook(:'b') = '{"ready": false, "eligible": 0}', 'our team sees the count');
SELECT public.t_assert((SELECT body ~ 'No approved Pro is free' FROM public.notifications WHERE entity_id = :'b' AND event = 'booking.requested' AND user_id = :own), 'our team is told in the alert');
SELECT public.t_assert(public.approve_booking(:'b') = '{"assigned": false}', 'approving says nobody could take it');
SELECT public.approve_booking(:'b');
SELECT public.t_assert((SELECT status = 'open' AND pro_id IS NULL AND approved_at IS NULL AND visit_payment_status = 'not_due' FROM public.bookings WHERE id = :'b'), 'no false confirmation and nothing to pay');
SELECT public.t_assert(pg_temp.told(:'b', 'booking.no_pro', :cus) = 1 AND pg_temp.told(:'b', 'booking.assigned') = 0 AND pg_temp.history(:'b', 'no_pro') = 1, 'the customer is told once, and never that it is confirmed');
SELECT public.t_as(:cus);
SELECT public.t_assert((SELECT body ~ 'No Pro approved for Auto One' AND body ~ 'not confirmed' AND body ~ 'not been charged' FROM public.notifications WHERE entity_id = :'b' AND event = 'booking.no_pro'), 'in plain words');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Who counts. Seven Pros who must not get it, one at a time.
SELECT pg_temp.pro(1, :'s2', :'cat') AS p1 \gset
SELECT pg_temp.pro(2, :'s1', :'other') AS p2 \gset
SELECT pg_temp.pro(3, :'s1', :'cat', '411096', 'pending') AS p3 \gset
SELECT pg_temp.pro(4, :'s1', :'cat', '411096', 'approved', 'off_duty') AS p4 \gset
SELECT pg_temp.pro(5, :'s1', :'cat', '411099') AS p5 \gset
SELECT pg_temp.pro(6, :'s1', :'cat') AS p6 \gset
SELECT public.t_assert(pg_temp.eligible(:'b') = '6', 'only the one approved Pro: ' || pg_temp.eligible(:'b'));
INSERT INTO public.pro_leaves(pro_id, starts_on, ends_on) VALUES (:'p6', :'d', :'d');
SELECT public.t_assert(pg_temp.eligible(:'b') = 'none', 'on leave'); DELETE FROM public.pro_leaves WHERE pro_id = :'p6';
UPDATE public.pro_documents SET state = 'rejected' WHERE pro_id = :'p6';
SELECT public.t_assert(pg_temp.eligible(:'b') = 'none', 'photo ID refused'); UPDATE public.pro_documents SET state = 'verified' WHERE pro_id = :'p6';
UPDATE public.society_pro_checks SET state = 'rejected' WHERE item_key = 'phone' AND membership_id = (SELECT id FROM public.society_pros WHERE pro_id = :'p6');
SELECT public.t_assert(pg_temp.eligible(:'b') = 'none', 'a required check failed'); UPDATE public.society_pro_checks SET state = 'verified' WHERE item_key = 'phone' AND membership_id = (SELECT id FROM public.society_pros WHERE pro_id = :'p6');
UPDATE public.pros SET status = 'suspended', status_note = 'Test' WHERE id = :'p6';
SELECT public.t_assert(pg_temp.eligible(:'b') = 'none', 'suspended'); UPDATE public.pros SET status = 'approved', availability = 'available' WHERE id = :'p6';
INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (:'b', :'p6', 'test');
SELECT public.t_assert(pg_temp.eligible(:'b') = 'none', 'gave this job back before'); DELETE FROM public.booking_pro_exclusions WHERE booking_id = :'b';

-- Somebody can take it now: our team hears once.
SELECT public.tt_sweep_jobs(); SELECT public.tt_sweep_jobs();
SELECT public.t_assert(pg_temp.told(:'b', 'booking.pro_free', :own) = 1, 'our team hears once that a Pro is free');
SELECT public.t_assert((SELECT status = 'open' FROM public.bookings WHERE id = :'b'), 'but nothing is approved by itself');

-- ---------------------------------------------------------------------------
-- Who may approve, and that nobody picks a Pro by hand.
SET ROLE authenticated;
SELECT public.t_as(x) , public.t_expect(format('SELECT public.approve_booking(%L)', :'b'), '42501', 'approves: ' || x), public.t_expect(format('SELECT public.change_booking_pro(%L, ''Cannot come'')', :'b'), '42501', 'changes: ' || x)
  FROM unnest(ARRAY[:cus, :cu2, :sup, :sad, '96100000-0000-0000-0000-000000000006']::uuid[]) x;
SELECT public.t_as(:own);
SELECT public.t_expect(format('SELECT public.assign_booking(%L, %L)', :'b', :'p6'), '42501', 'our own team picks a Pro by hand');
SELECT public.t_expect(format('SELECT * FROM public.tt_eligible_pros(%L)', :'b'), '42501', 'a browser lists Pros');
SELECT public.t_expect(format('SELECT public.tt_auto_assign(%L, NULL)', :'b'), '42501', 'a browser skips the approval');
SET ROLE anon; SELECT public.t_expect(format('SELECT public.approve_booking(%L)', :'b'), '42501', 'signed out'); SET ROLE authenticated;

SELECT public.t_assert((public.approve_booking(:'b', 'Gate 2, ring twice')->>'pro') = 'Auto 6', 'approving gives it to the eligible Pro');
SELECT public.t_assert((SELECT status = 'assigned' AND pro_id = :'p6' AND approved_at IS NOT NULL AND visit_payment_status = 'due' AND assigned_by = :own FROM public.bookings WHERE id = :'b'), 'approved, with a Pro, payment due');
SELECT public.t_assert(pg_temp.told(:'b', 'booking.assigned', :cus) = 1 AND pg_temp.told(:'b', 'booking.assigned', '96100000-0000-0000-0000-000000000006') = 1, 'the customer and the Pro are told, once each');
SELECT public.t_assert(pg_temp.history(:'b', 'assign_note') = 1, 'the note reaches the Pro');
SELECT public.t_refuse(format('SELECT public.approve_booking(%L)', :'b'), 'not waiting for approval', 'approved twice');
-- One Pro, so the times next to it are full, and a request that got in can't be confirmed.
SELECT public.t_refuse(format('SELECT pg_temp.ask(%L, %L, %L, %L, ''11:00'', %L)', :cu2, :'a2', :'cat', :'d', :'s1'), 'fully booked', 'a second booking on the same Pro');

-- ---------------------------------------------------------------------------
-- Another Pro, before anyone sets off.
SELECT public.t_as(:own);
SELECT public.t_refuse(format('SELECT public.change_booking_pro(%L, ''no'')', :'b'), 'Say why', 'no reason');
SELECT public.t_assert(public.change_booking_pro(:'b', 'His bike broke down') = '{"assigned": false}', 'nobody else');
SELECT public.t_assert((SELECT pro_id = :'p6' AND status = 'assigned' FROM public.bookings WHERE id = :'b') AND pg_temp.history(:'b', 'release_reason') = 0, 'so nothing changes');
RESET ROLE; SELECT pg_temp.pro(7, :'s1', :'cat') AS p7 \gset
SET ROLE authenticated; SELECT public.t_as(:own);
SELECT public.t_assert(public.change_booking_pro(:'b', 'His bike broke down')->>'pro' = 'Auto 7', 'the next eligible Pro gets it');
SELECT public.t_assert(pg_temp.told(:'b', 'booking.unassigned', '96100000-0000-0000-0000-000000000006') = 1 AND pg_temp.eligible(:'b') = 'none', 'the first Pro is told and does not get it back');
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.booking_status_history WHERE booking_id = :'b' AND event = 'release_reason' AND customer_visible), 'the reason stays with our team');
-- Given back: it waits for approval again, and nobody is left.
SELECT public.t_as('96100000-0000-0000-0000-000000000007'); SELECT public.release_booking(:'b', 'Family emergency');
SELECT public.t_as(:own);
SELECT public.t_assert((SELECT status = 'open' FROM public.bookings WHERE id = :'b') AND public.approve_booking(:'b') = '{"assigned": false}', 'both have had it, so it cannot be confirmed');

-- ---------------------------------------------------------------------------
-- The order: fewest jobs in hand, then rating, then whoever waited longest.
RESET ROLE;
UPDATE public.pros SET rating_avg = 4.9, rating_count = 9 WHERE id = :'p7'; UPDATE public.pros SET rating_avg = 4.1, rating_count = 9 WHERE id = :'p6';
SET ROLE authenticated;
SELECT pg_temp.ask(:cu2, :'a2', :'cat', :'d'::date + 1, '10:00', :'s1') AS c \gset
SELECT public.t_assert(pg_temp.eligible(:'c') = '76', 'better rated first: ' || pg_temp.eligible(:'c'));
SELECT public.t_as(:own); SELECT public.t_assert(public.approve_booking(:'c')->>'pro' = 'Auto 7', 'and gets it');
SELECT pg_temp.ask(:cu2, :'a2', :'cat', :'d'::date + 1, '16:00', :'s1') AS c2 \gset
SELECT public.t_assert(pg_temp.eligible(:'c2') = '67', 'then the one with fewer jobs: ' || pg_temp.eligible(:'c2'));
-- The first choice falls away between the list and the lock: the next one gets it.
RESET ROLE;
CREATE FUNCTION public.t_trip() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.pro_id = TG_ARGV[0]::uuid THEN RAISE EXCEPTION 'refused at the last moment' USING ERRCODE = 'P0001'; END IF; RETURN NEW; END $$;
SELECT format('CREATE TRIGGER t_trip BEFORE UPDATE OF pro_id ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.t_trip(%L)', :'p6') \gexec
SET ROLE authenticated; SELECT public.t_as(:own);
SELECT public.t_assert(public.approve_booking(:'c2')->>'pro' = 'Auto 7' AND pg_temp.told(:'c2', 'booking.assigned', '96100000-0000-0000-0000-000000000006') = 0, 'a failure moves on to the next Pro and tells nobody by mistake');
RESET ROLE; DROP TRIGGER t_trip ON public.bookings; DROP FUNCTION public.t_trip();

-- ---------------------------------------------------------------------------
-- Urgent, closed society, passed time, own booking.
SET ROLE authenticated;
SELECT pg_temp.ask(:cu2, :'a2', :'cat', NULL, NULL, :'s1', true) AS u \gset
SELECT public.t_as(:own); SELECT public.t_assert((public.approve_booking(:'u')->>'assigned')::boolean AND (SELECT preferred_start > now() - interval '1 minute' FROM public.bookings WHERE id = :'u'), 'an urgent visit starts when it is approved');
SELECT pg_temp.ask(:cus, :'a', :'cat', :'d'::date + 2, '10:00', :'s1') AS e \gset
SELECT pg_temp.ask(:cus, :'a', :'cat', :'d'::date + 2, '15:00', :'s1') AS f \gset
RESET ROLE; UPDATE public.bookings SET preferred_start = now() - interval '3 hours', preferred_end = now() - interval '2 hours' WHERE id = :'e';
SET ROLE authenticated; SELECT public.t_as(:own);
SELECT public.t_refuse(format('SELECT public.approve_booking(%L)', :'e'), 'time has passed', 'approved after its time');
RESET ROLE; UPDATE public.bookings SET customer_id = :own WHERE id = :'f'; SET ROLE authenticated; SELECT public.t_as(:own);
SELECT public.t_refuse(format('SELECT public.approve_booking(%L)', :'f'), 'your own job', 'staff approve their own');
SELECT public.t_assert(NOT public.booking_outlook(:'f') ? 'eligible', 'on their own booking staff are a customer');
RESET ROLE; UPDATE public.bookings SET customer_id = :cus WHERE id = :'f'; UPDATE public.society SET is_active = false WHERE id = :'s1'; SET ROLE authenticated; SELECT public.t_as(:own);
SELECT public.t_refuse(format('SELECT public.approve_booking(%L)', :'f'), 'has closed', 'the society closed');
SELECT public.t_assert(pg_temp.eligible(:'f') = 'none', 'no Pro of another society steps in by itself');
SELECT public.approve_society_change(:'f', 'Agreed with the customer by phone');
SELECT public.t_assert(pg_temp.eligible(:'f') = '1' AND public.approve_booking(:'f')->>'pro' = 'Auto 1', 'only after that decision may an approved Pro of another society come');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
\echo '  auto assignment: ok'
