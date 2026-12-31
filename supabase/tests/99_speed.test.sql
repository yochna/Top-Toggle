-- Faster reads (20261231001900): the same answers, with the slow part gone.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

-- Who is asking is looked up once per query, never once per row.
SELECT public.t_assert((SELECT string_agg(tablename || '.' || policyname, ', ') FROM pg_policies WHERE schemaname = 'public' AND cmd = 'SELECT' AND 'authenticated' = ANY (roles)
  AND qual ~ '(?<!SELECT )(?<![a-z_.])((public\.)?has_permission\(''|(public\.)?current_pro_id\(\)|(public\.)?is_staff\(\)|(public\.)?can_view_profile\(|auth\.uid\(\))') IS NULL, 'a read rule asks again for every row');
SELECT public.t_assert(NOT has_function_privilege('authenticated', 'public.tt_slot_rooms(timestamptz[], uuid, text, numeric, numeric, uuid, uuid, uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.tt_slot_rooms(timestamptz[], uuid, text, numeric, numeric, uuid, uuid, uuid)', 'EXECUTE'), 'the inner function stays inside');

-- Two Pros in a place of their own.
\set cust '''99200000-0000-0000-0000-000000000001'''
\set addr '''99200000-0000-0000-0000-0000000000a1'''
\set far '''99200000-0000-0000-0000-0000000000a2'''
\set b1 '''99200000-0000-0000-0000-0000000000b1'''
\set b2 '''99200000-0000-0000-0000-0000000000b2'''
\set b3 '''99200000-0000-0000-0000-0000000000b3'''
SELECT id AS cat FROM public.service_categories WHERE slug = 'plumber' \gset
SELECT estimated_duration_minutes + (SELECT travel_buffer_minutes FROM public.app_settings) AS len FROM public.service_categories WHERE id = :'cat' \gset
INSERT INTO auth.users(id, email) SELECT ('99200000-0000-0000-0000-00000000000' || n)::uuid, 'speed' || n || '@sp.test' FROM generate_series(1, 3) n;
SET session_replication_role = replica;
INSERT INTO public.society(name, area, city, pincode, is_active) VALUES ('Speedy', 'S', 'Pune', '411098', true) RETURNING id AS soc \gset
INSERT INTO public.pros(id, user_id, full_name, phone, base_pincode, status, availability)
  SELECT ('99200000-0000-0000-0000-0000000000c' || n)::uuid, ('99200000-0000-0000-0000-00000000000' || n + 1)::uuid, 'Speed ' || n, '+91977000000' || n, '411098', 'approved', 'available' FROM generate_series(1, 2) n;
INSERT INTO public.pro_skills(pro_id, category_id) SELECT id, :'cat' FROM public.pros WHERE base_pincode = '411098';
INSERT INTO public.pro_documents(pro_id, kind, storage_path, mime_type, size_bytes, state) SELECT id, 'id_proof', 'speed/' || id, 'image/png', 1, 'verified' FROM public.pros WHERE base_pincode = '411098';
INSERT INTO public.society_pros(society_id, pro_id, status, decided_at) SELECT :'soc', id, 'approved', now() FROM public.pros WHERE base_pincode = '411098';
INSERT INTO public.society_pro_checks(membership_id, item_key, state) SELECT m.id, v.key, 'verified' FROM public.society_pros m, public.verification_items v WHERE m.society_id = :'soc';
INSERT INTO public.addresses(id, user_id, contact_name, contact_phone, line1, area, city, pincode) VALUES (:addr, :cust, 'S', '+919770000009', 'Line one', 'Area', 'Pune', '411098'), (:far, :cust, 'S', '+919770000009', 'Line one', 'Area', 'Pune', '411097');

-- The first working day from the day after tomorrow, at the opening hour.
SELECT d AS day, (d + s.work_start) AT TIME ZONE s.timezone AS open FROM public.app_settings s, LATERAL (SELECT g::date AS d FROM generate_series(current_date + 2, current_date + 9, interval '1 day') g
  WHERE extract(isodow FROM g)::smallint = ANY (s.working_days) AND NOT EXISTS (SELECT 1 FROM public.holidays WHERE holiday_on = g::date) ORDER BY g LIMIT 1) x \gset
CREATE FUNCTION pg_temp.job(p_id uuid, p_status public.booking_status, p_pro uuid, p_at timestamptz, p_cat uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.bookings(id, reference, customer_id, address_id, address, pincode, category_id, description, status, preferred_start, preferred_end, pro_id)
  VALUES (p_id, 'SPEED-' || right(p_id::text, 2), '99200000-0000-0000-0000-000000000001', '99200000-0000-0000-0000-0000000000a1', '{}', '411098', p_cat, 'speed test job', p_status, p_at, p_at + interval '1 hour', p_pro) $$;
SELECT public.t_as(:cust);
CREATE FUNCTION pg_temp.free(p_day date, p_cat uuid, p_addr uuid, p_booking uuid DEFAULT NULL) RETURNS boolean LANGUAGE sql AS $$
  SELECT available FROM public.booking_slots(p_day, 1, p_cat, p_addr, NULL, p_booking) ORDER BY slot LIMIT 1 $$;
-- The rule as it was written before, one Pro and one time after the other.
CREATE FUNCTION pg_temp.before(p_at timestamptz, p_cat uuid, p_pin text, p_customer uuid, p_len integer) RETURNS integer LANGUAGE sql AS $$
  WITH ids AS (SELECT p.id FROM public.pros p WHERE p.user_id IS DISTINCT FROM p_customer AND public.tt_pro_covers(p, p_cat, p_pin, NULL, NULL, NULL))
  SELECT CASE WHEN (SELECT count(*) FROM ids) > 0 THEN greatest((SELECT count(*) FROM ids WHERE public.tt_pro_free(id, p_at, (SELECT estimated_duration_minutes FROM public.service_categories WHERE id = p_cat), NULL))
    - (SELECT count(*) FROM public.bookings b WHERE b.status = 'open' AND b.category_id = p_cat AND b.preferred_start < p_at + make_interval(mins => p_len) AND p_at < b.preferred_start + make_interval(mins => p_len)
       AND EXISTS (SELECT 1 FROM ids JOIN public.pros p USING (id) WHERE public.tt_pro_covers(p, b.category_id, b.pincode, b.lat, b.lng, b.society_id))), 0)::integer END $$;
CREATE FUNCTION pg_temp.same(p_day date, p_cat uuid, p_len integer) RETURNS boolean LANGUAGE sql AS $$
  SELECT count(*) > 0 AND bool_and(public.tt_slot_room(at, p_cat, '411098', NULL, NULL, NULL, '99200000-0000-0000-0000-000000000001', NULL) IS NOT DISTINCT FROM pg_temp.before(at, p_cat, '411098', '99200000-0000-0000-0000-000000000001', p_len)
      AND available = (pg_temp.before(at, p_cat, '411098', '99200000-0000-0000-0000-000000000001', p_len) > 0))
  FROM public.booking_slots(p_day, 5, p_cat, '99200000-0000-0000-0000-0000000000a1') q, public.app_settings s, LATERAL (SELECT (q.day + q.slot) AT TIME ZONE s.timezone AS at) x WHERE q.slot IS NOT NULL $$;

SELECT public.t_assert(pg_temp.free(:'day', :'cat', :addr) AND pg_temp.same(:'day', :'cat', :len), 'two free Pros');
SELECT pg_temp.job(:b1, 'open', NULL, :'open', :'cat');
SELECT public.t_assert(pg_temp.free(:'day', :'cat', :addr) AND pg_temp.same(:'day', :'cat', :len), 'one request waiting leaves room for one');
SELECT pg_temp.job(:b2, 'assigned', '99200000-0000-0000-0000-0000000000c1', :'open', :'cat');
SELECT public.t_assert(NOT pg_temp.free(:'day', :'cat', :addr) AND pg_temp.same(:'day', :'cat', :len), 'one waiting and one Pro at work: full');
SELECT public.t_assert(pg_temp.free(:'day', :'cat', :addr, :b1), 'moving the waiting one doesn''t count it against itself');
SELECT public.t_assert(pg_temp.free(:'day', :'cat', :far), 'where nobody works yet, the request can still be sent');
UPDATE public.bookings SET status = 'cancelled', cancelled_at = now() WHERE id = :b1;
SELECT public.t_assert(pg_temp.free(:'day', :'cat', :addr) AND pg_temp.same(:'day', :'cat', :len), 'a cancelled one gives its time back');
INSERT INTO public.pro_leaves(pro_id, starts_on, ends_on) VALUES ('99200000-0000-0000-0000-0000000000c2', :'day', :'day');
SELECT public.t_assert(NOT pg_temp.free(:'day', :'cat', :addr) AND pg_temp.same(:'day', :'cat', :len), 'the other Pro on leave: full');
UPDATE public.bookings SET status = 'closed', closed_at = now() WHERE id = :b2;
SELECT public.t_assert(pg_temp.free(:'day', :'cat', :addr) AND pg_temp.same(:'day', :'cat', :len), 'a finished job frees the Pro');
UPDATE public.pros SET availability = 'off_duty' WHERE id = '99200000-0000-0000-0000-0000000000c1';
SELECT public.t_assert(pg_temp.same(:'day', :'cat', :len) AND NOT pg_temp.free(:'day', :'cat', :addr), 'a Pro taking no jobs isn''t counted');
DELETE FROM public.pro_leaves WHERE pro_id::text LIKE '99200000%';
DELETE FROM public.bookings WHERE reference LIKE 'SPEED-%';
DELETE FROM public.pros WHERE base_pincode = '411098';
SET session_replication_role = origin;
SELECT set_config('request.jwt.claim.sub', '', false);
