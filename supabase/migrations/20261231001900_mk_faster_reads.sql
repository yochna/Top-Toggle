-- The same answers, sooner. Nobody sees more or less than before, and no booking
-- rule changes.
--
-- 1. Staff permissions were looked up again for every row a page counted. In a
--    sub-select the answer is found once per query.
-- 2. The booking form worked out which Pros can do the job again for each of
--    about 160 times. Now it is once per page.

-- ---------------------------------------------------------------------------
-- 1. Read rules: who is asking doesn't change from row to row
-- ---------------------------------------------------------------------------
DO $$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT schemaname, tablename, policyname, qual FROM pg_policies WHERE schemaname = 'public' AND cmd = 'SELECT' AND 'authenticated' = ANY (roles) LOOP
    v := regexp_replace(r.qual, '(?<!SELECT )(?<![a-z_.])((?:public\.)?has_permission\(''[a-z_.]+''::text\)|(?:public\.)?current_pro_id\(\)|(?:public\.)?is_staff\(\)|auth\.uid\(\))', '(SELECT \1)', 'g');
    IF v <> r.qual THEN EXECUTE format('ALTER POLICY %I ON %I.%I USING (%s)', r.policyname, r.schemaname, r.tablename, v); END IF;
  END LOOP;
END $$;

-- can_view_profile(id), written out so the permissions are looked up once.
ALTER POLICY p_profiles_read ON public.profiles USING (
  id = (SELECT auth.uid()) OR (SELECT public.has_permission('customers.view')) OR (SELECT public.has_permission('pros.view'))
  OR (SELECT public.has_permission('bookings.view_all')) OR (SELECT public.has_permission('staff.manage')));

-- ---------------------------------------------------------------------------
-- 2. Free times
-- ---------------------------------------------------------------------------
-- Bookings at one time are counted for every time shown and for every request.
CREATE INDEX bookings_start ON public.bookings(preferred_start) WHERE status <> 'cancelled';

-- How many more requests each time can take. No rows when no Pro covers the job.
CREATE FUNCTION public.tt_slot_rooms(p_starts timestamptz[], p_category uuid, p_pincode text, p_lat numeric, p_lng numeric, p_society uuid, p_customer uuid, p_exclude uuid)
RETURNS TABLE(start_at timestamptz, room integer) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_min integer; v_len interval; v_ids uuid[]; v_check uuid[]; v_waiting timestamptz[];
BEGIN
  SELECT estimated_duration_minutes INTO v_min FROM public.service_categories WHERE id = p_category;
  SELECT make_interval(mins => v_min + travel_buffer_minutes) INTO v_len FROM public.app_settings WHERE id;
  SELECT array_agg(p.id) INTO v_ids FROM public.pros p WHERE p.status = 'approved' AND p.availability = 'available' AND p.user_id IS DISTINCT FROM p_customer
    AND public.tt_pro_covers(p, p_category, p_pincode, p_lat, p_lng, p_society);
  IF v_ids IS NULL THEN RETURN; END IF;
  -- A Pro with no job in hand and no leave is free at every time.
  SELECT coalesce(array_agg(x), '{}') INTO v_check FROM unnest(v_ids) x
  WHERE EXISTS (SELECT 1 FROM public.bookings o WHERE o.pro_id = x AND o.status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval'))
     OR EXISTS (SELECT 1 FROM public.pro_leaves l WHERE l.pro_id = x);
  -- Requests waiting for approval will need one of the same Pros.
  SELECT coalesce(array_agg(b.preferred_start), '{}') INTO v_waiting FROM public.bookings b
  WHERE b.status = 'open' AND b.category_id = p_category AND b.id IS DISTINCT FROM p_exclude
    AND b.preferred_start < (SELECT max(t) FROM unnest(p_starts) t) + v_len AND (SELECT min(t) FROM unnest(p_starts) t) < b.preferred_start + v_len
    AND EXISTS (SELECT 1 FROM public.pros p WHERE p.id = ANY (v_ids) AND public.tt_pro_covers(p, b.category_id, b.pincode, b.lat, b.lng, b.society_id));
  RETURN QUERY SELECT t, greatest(cardinality(v_ids) - cardinality(v_check)
      + (SELECT count(*) FROM unnest(v_check) x WHERE public.tt_pro_free(x, t, v_min, p_exclude))
      - (SELECT count(*) FROM unnest(v_waiting) w WHERE w < t + v_len AND t < w + v_len), 0)::integer
    FROM unnest(p_starts) t;
END $$;
REVOKE ALL ON FUNCTION public.tt_slot_rooms(timestamptz[], uuid, text, numeric, numeric, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- One time, for the check when a request is sent: the same rule as the form shows.
CREATE OR REPLACE FUNCTION public.tt_slot_room(p_start timestamptz, p_category uuid, p_pincode text, p_lat numeric, p_lng numeric, p_society uuid, p_customer uuid, p_exclude uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT r.room FROM public.tt_slot_rooms(ARRAY[p_start], p_category, p_pincode, p_lat, p_lng, p_society, p_customer, p_exclude) r;
$$;

CREATE OR REPLACE FUNCTION public.booking_slots(p_from date, p_days integer DEFAULT 14, p_category_id uuid DEFAULT NULL, p_address_id uuid DEFAULT NULL, p_society_id uuid DEFAULT NULL, p_booking_id uuid DEFAULT NULL)
RETURNS TABLE(day date, slot time, available boolean, reason text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  s public.app_settings := public.tt_settings();
  v_today date := (now() AT TIME ZONE s.timezone)::date;
  t time; v_times time[] := '{}';
  v_cat uuid := p_category_id; v_pin text; v_lat numeric; v_lng numeric; v_soc uuid := p_society_id; v_cust uuid := auth.uid(); b public.bookings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_booking_id IS NOT NULL THEN
    SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
    IF b.id IS NULL OR NOT (b.customer_id = auth.uid() OR public.has_permission('bookings.view_all')) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
    v_cat := b.category_id; v_pin := b.pincode; v_lat := b.lat; v_lng := b.lng; v_soc := b.society_id; v_cust := b.customer_id;
  ELSIF p_address_id IS NOT NULL THEN
    SELECT pincode, lat, lng INTO v_pin, v_lat, v_lng FROM public.addresses WHERE id = p_address_id AND user_id = auth.uid();
  END IF;
  t := s.work_start;
  WHILE t + make_interval(mins => s.slot_minutes) <= s.work_end LOOP
    v_times := v_times || t;
    t := t + make_interval(mins => s.slot_minutes);
    EXIT WHEN t = '00:00'::time;
  END LOOP;
  RETURN QUERY
  WITH days AS (
    SELECT g::date AS d, CASE WHEN NOT (extract(isodow FROM g)::smallint = ANY (s.working_days)) THEN 'closed'
      WHEN EXISTS (SELECT 1 FROM public.holidays h WHERE h.holiday_on = g::date) THEN 'holiday' END AS off
    FROM generate_series(greatest(p_from, v_today), least(p_from + least(p_days, 31) - 1, v_today + s.booking_horizon_days), interval '1 day') g
  ), times AS MATERIALIZED (
    SELECT x.d, u.t, (x.d + u.t) AT TIME ZONE s.timezone AS at, (x.d + u.t) AT TIME ZONE s.timezone <= now() + make_interval(mins => s.slot_lead_minutes) AS past
    FROM days x CROSS JOIN unnest(v_times) AS u(t) WHERE x.off IS NULL
  ), taken AS (
    SELECT o.preferred_start AS at, count(*) AS n FROM public.bookings o
    WHERE o.preferred_start = ANY (ARRAY(SELECT x.at FROM times x WHERE NOT x.past)) AND o.status <> 'cancelled' AND o.priority <> 'emergency' AND o.id IS DISTINCT FROM p_booking_id
    GROUP BY o.preferred_start
  ), rooms AS MATERIALIZED (
    SELECT r.start_at, r.room FROM public.tt_slot_rooms(ARRAY(SELECT x.at FROM times x WHERE NOT x.past), v_cat, v_pin, v_lat, v_lng, v_soc, v_cust, p_booking_id) r
    WHERE v_cat IS NOT NULL AND v_pin IS NOT NULL
  ), answer AS (
    SELECT x.d, x.t, x.past, NOT x.past AND coalesce(k.n, 0) < s.max_bookings_per_slot AND coalesce(r.room, 1) > 0 AS ok
    FROM times x LEFT JOIN taken k ON k.at = x.at LEFT JOIN rooms r ON r.start_at = x.at
  )
  SELECT q.d, q.t, q.ok, CASE WHEN q.past THEN 'past' WHEN NOT q.ok THEN 'full' END FROM answer q
  UNION ALL SELECT x.d, NULL, false, x.off FROM days x WHERE x.off IS NOT NULL
  ORDER BY 1, 2;
END $$;

-- The day view in Admin: the same Pros at every hour.
CREATE OR REPLACE FUNCTION public.slot_capacity(p_date date)
RETURNS TABLE(slot time, booked integer, waiting integer, urgent integer, pros_free integer, pros_total integer, max_bookings integer) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE s public.app_settings := public.tt_settings(); t time; v_from timestamptz; v_to timestamptz; v_ids uuid[];
BEGIN
  IF NOT public.has_permission('bookings.view_all') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_date IS NULL OR NOT (extract(isodow FROM p_date)::smallint = ANY (s.working_days)) OR EXISTS (SELECT 1 FROM public.holidays WHERE holiday_on = p_date) THEN RETURN; END IF;
  SELECT coalesce(array_agg(p.id), '{}') INTO v_ids FROM public.pros p WHERE p.status = 'approved' AND p.availability = 'available' AND public.tt_pro_cleared(p.id, NULL);
  t := s.work_start;
  WHILE t + make_interval(mins => s.slot_minutes) <= s.work_end LOOP
    v_from := (p_date + t) AT TIME ZONE s.timezone; v_to := v_from + make_interval(mins => s.slot_minutes);
    slot := t; max_bookings := s.max_bookings_per_slot;
    SELECT count(*) FILTER (WHERE b.priority <> 'emergency'), count(*) FILTER (WHERE b.status = 'open'), count(*) FILTER (WHERE b.priority = 'emergency')
      INTO booked, waiting, urgent FROM public.bookings b WHERE b.status <> 'cancelled' AND b.preferred_start >= v_from AND b.preferred_start < v_to;
    SELECT count(*), count(*) FILTER (WHERE public.tt_pro_free(x, v_from, s.slot_minutes, NULL)) INTO pros_total, pros_free FROM unnest(v_ids) x;
    RETURN NEXT;
    t := t + make_interval(mins => s.slot_minutes);
    EXIT WHEN t = '00:00'::time;
  END LOOP;
END $$;
