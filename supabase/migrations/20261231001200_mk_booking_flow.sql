-- New booking flow.
--
--   request -> our team approves and assigns -> customer pays the visit charge by
--   UPI -> we verify it -> Pro sets off -> arrival code -> work -> photos and
--   completion code -> completed -> rating
--
-- Jobs already taken when this runs finish under the old rules (flow = 1). Every
-- new job, and every job still waiting for a Pro, uses the new ones (flow = 2).

-- ---------------------------------------------------------------------------
-- 1. Columns and settings
-- ---------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN flow smallint NOT NULL DEFAULT 1 CHECK (flow IN (1, 2)),
  ADD COLUMN review_started_at timestamptz,
  ADD COLUMN approved_at timestamptz,
  ADD COLUMN rejected_at timestamptz,
  ADD COLUMN visit_payment_status text NOT NULL DEFAULT 'not_due'
    CHECK (visit_payment_status IN ('not_due', 'due', 'checking', 'paid', 'waived', 'refund_due', 'refunded')),
  ADD COLUMN visit_paid_at timestamptz,
  ADD COLUMN completion_alerted_at timestamptz,
  -- The society it was booked for, kept when that society closed and our team
  -- agreed to look for a Pro elsewhere.
  ADD COLUMN original_society_id uuid REFERENCES public.society(id) ON DELETE RESTRICT,
  ADD CONSTRAINT bookings_rejected_check CHECK (rejected_at IS NULL OR status = 'cancelled');
UPDATE public.bookings SET flow = 2, offered_pro_id = NULL, offer_expires_at = NULL WHERE status = 'open';
ALTER TABLE public.bookings ALTER COLUMN flow SET DEFAULT 2;
CREATE INDEX bookings_open_requests ON public.bookings(category_id, preferred_start) WHERE status = 'open';

ALTER TABLE public.addresses
  ADD COLUMN flat_no text CHECK (length(flat_no) <= 40),
  ADD COLUMN building text CHECK (length(building) <= 120),
  ADD COLUMN society_id uuid REFERENCES public.society(id) ON DELETE SET NULL;

ALTER TABLE public.app_settings
  ADD COLUMN travel_buffer_minutes integer NOT NULL DEFAULT 30 CHECK (travel_buffer_minutes BETWEEN 0 AND 240),
  ADD COLUMN slot_lead_minutes integer NOT NULL DEFAULT 30 CHECK (slot_lead_minutes BETWEEN 0 AND 1440),
  -- When our team is told that something is wrong.
  ADD COLUMN late_alert_minutes integer NOT NULL DEFAULT 30 CHECK (late_alert_minutes BETWEEN 5 AND 1440),
  ADD COLUMN overrun_alert_minutes integer NOT NULL DEFAULT 120 CHECK (overrun_alert_minutes BETWEEN 15 AND 2880),
  ADD COLUMN payment_alert_minutes integer NOT NULL DEFAULT 60 CHECK (payment_alert_minutes BETWEEN 5 AND 2880),
  ADD COLUMN unsettled_alert_hours integer NOT NULL DEFAULT 24 CHECK (unsettled_alert_hours BETWEEN 1 AND 336);
GRANT UPDATE (travel_buffer_minutes, slot_lead_minutes, late_alert_minutes, overrun_alert_minutes, payment_alert_minutes, unsettled_alert_hours) ON public.app_settings TO authenticated;
-- One-hour slots, so somebody booking at 1 PM can choose 2 to 3 PM.
UPDATE public.app_settings SET slot_minutes = 60 WHERE slot_minutes = 120;

-- Visit charge: standard and urgent, each with its own split. Never readable by customers.
ALTER TABLE public.visit_fee_config
  ADD COLUMN urgent_amount_paise integer NOT NULL DEFAULT 15000 CHECK (urgent_amount_paise >= 0),
  ADD COLUMN urgent_platform_paise integer NOT NULL DEFAULT 10000 CHECK (urgent_platform_paise >= 0),
  ADD COLUMN urgent_pro_paise integer NOT NULL DEFAULT 5000 CHECK (urgent_pro_paise >= 0),
  ADD CONSTRAINT visit_fee_config_urgent_check CHECK (urgent_platform_paise + urgent_pro_paise = urgent_amount_paise);

-- The split for one booking, fixed when it is made.
CREATE TABLE public.booking_fee_splits (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  platform_paise integer NOT NULL CHECK (platform_paise >= 0),
  pro_paise integer NOT NULL CHECK (pro_paise >= 0),
  is_urgent boolean NOT NULL
);

-- A customer's "I have paid by UPI". It is only a claim until our team finds the money.
CREATE TABLE public.visit_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  reference text NOT NULL CHECK (reference ~ '^[0-9]{12}$'),
  proof_path text,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'verified', 'rejected')),
  submitted_by uuid NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_at timestamptz,
  note text,
  transaction_id uuid REFERENCES public.payment_transactions(id),
  CHECK ((status = 'verified') = (transaction_id IS NOT NULL))
);
CREATE UNIQUE INDEX visit_payments_reference ON public.visit_payments(reference) WHERE status <> 'rejected';
CREATE UNIQUE INDEX visit_payments_one_open ON public.visit_payments(booking_id) WHERE status = 'submitted';
CREATE INDEX visit_payments_queue ON public.visit_payments(submitted_at) WHERE status = 'submitted';

CREATE TABLE public.cancellation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 5 AND 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  refund_visit boolean,
  decision_note text,
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_at timestamptz
);
CREATE UNIQUE INDEX cancellation_requests_one_open ON public.cancellation_requests(booking_id) WHERE status = 'pending';

-- Every try at an arrival or completion code. The code itself is never written here.
CREATE TABLE public.booking_code_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('arrival', 'completion')),
  ok boolean NOT NULL,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX booking_code_attempts_booking ON public.booking_code_attempts(booking_id, kind, created_at DESC);
CREATE TRIGGER trg_booking_code_attempts_fixed BEFORE UPDATE ON public.booking_code_attempts FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

-- The completion code is stored only as a salted hash.
CREATE TABLE public.booking_completion_codes (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  salt uuid NOT NULL DEFAULT gen_random_uuid(),
  code_hash text NOT NULL,
  notification_id uuid REFERENCES public.notifications(id) ON DELETE SET NULL,
  attempts integer NOT NULL DEFAULT 0,
  sends integer NOT NULL DEFAULT 1,
  sent_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz
);

-- Visit charges now come to us, so we owe Pros their share.
CREATE TABLE public.pro_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE RESTRICT,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  reference text NOT NULL CHECK (length(trim(reference)) BETWEEN 4 AND 60),
  note text CHECK (length(note) <= 300),
  paid_by uuid NOT NULL,
  paid_at timestamptz NOT NULL DEFAULT now()
);
-- A second Pro on the same booking, after the first one came and the job was
-- taken back. The customer's charge already paid the first visit, so this share
-- is ours to pay, and our team decides on each one.
CREATE TABLE public.extra_visit_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE RESTRICT,
  first_pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE RESTRICT,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  note text CHECK (length(note) <= 500),
  UNIQUE (booking_id, pro_id),
  CHECK (pro_id <> first_pro_id),
  CHECK (status = 'pending' OR decided_at IS NOT NULL)
);
CREATE UNIQUE INDEX pro_payouts_reference ON public.pro_payouts(upper(reference));
CREATE INDEX pro_payouts_pro ON public.pro_payouts(pro_id, paid_at DESC);
CREATE TRIGGER trg_pro_payouts_fixed BEFORE UPDATE OR DELETE ON public.pro_payouts FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

ALTER TABLE public.reviews ADD COLUMN handled_at timestamptz, ADD COLUMN handled_by uuid, ADD COLUMN handled_note text CHECK (length(handled_note) <= 1000);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['booking_fee_splits', 'visit_payments', 'cancellation_requests', 'booking_code_attempts', 'booking_completion_codes', 'pro_payouts', 'extra_visit_shares'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;
GRANT SELECT ON public.visit_payments, public.cancellation_requests, public.booking_code_attempts, public.pro_payouts, public.extra_visit_shares TO authenticated;
CREATE POLICY p_extra_visit_shares_read ON public.extra_visit_shares FOR SELECT TO authenticated USING (pro_id = public.current_pro_id() OR public.has_permission('visit_fees.manage'));
CREATE POLICY p_visit_payments_read ON public.visit_payments FOR SELECT TO authenticated
  USING (public.is_booking_customer(booking_id) OR public.has_permission('payments.view') OR public.has_permission('visit_fees.manage'));
CREATE POLICY p_cancellation_requests_read ON public.cancellation_requests FOR SELECT TO authenticated
  USING (public.is_booking_customer(booking_id) OR public.has_permission('bookings.view_all'));
CREATE POLICY p_booking_code_attempts_read ON public.booking_code_attempts FOR SELECT TO authenticated USING (public.has_permission('bookings.view_all'));
CREATE POLICY p_pro_payouts_read ON public.pro_payouts FOR SELECT TO authenticated USING (pro_id = public.current_pro_id() OR public.has_permission('visit_fees.manage'));

INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('payment-proofs', 'payment-proofs', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
CREATE POLICY p_payment_proofs_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'payment-proofs' AND public.tt_path_uuid(name, 1) = auth.uid() AND public.storage_room_left('payment-proofs', auth.uid()::text, 50));
CREATE POLICY p_payment_proofs_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'payment-proofs' AND (public.tt_path_uuid(name, 1) = auth.uid() OR public.has_permission('visit_fees.manage')));

-- Photos of the problem are needed before a job exists, so they are uploaded to
-- the folder of the job about to be made. Only for a folder nobody else has used.
CREATE FUNCTION public.can_upload_draft(p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'storage' AS $$
  SELECT public.tt_path_uuid(p_name, 1) IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.bookings WHERE id = public.tt_path_uuid(p_name, 1))
    AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'booking-media' AND o.name LIKE split_part(p_name, '/', 1) || '/%'
                    AND coalesce(o.owner_id, o.owner::text) IS DISTINCT FROM auth.uid()::text)
    AND public.storage_room_left('booking-media', split_part(p_name, '/', 1), 10)
    AND (SELECT count(*) FROM storage.objects o WHERE o.bucket_id = 'booking-media' AND coalesce(o.owner_id, o.owner::text) = auth.uid()::text AND o.created_at > now() - interval '1 day') < 150;
$$;
CREATE POLICY p_booking_media_draft ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'booking-media' AND public.can_upload_draft(name));

CREATE OR REPLACE FUNCTION public.tt_status_label(p public.booking_status) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p
    WHEN 'open' THEN 'Request submitted' WHEN 'assigned' THEN 'Approved' WHEN 'on_the_way' THEN 'Pro on the way'
    WHEN 'arrived' THEN 'Pro arrived' WHEN 'in_progress' THEN 'Work in progress' WHEN 'awaiting_approval' THEN 'Estimate awaiting approval'
    WHEN 'work_completed' THEN 'Work done, waiting for your code' WHEN 'closed' THEN 'Completed' WHEN 'cancelled' THEN 'Cancelled' END;
$$;

-- TT-20261224-01: the day in our time zone, and that day's running number.
CREATE FUNCTION public.tt_next_booking_reference() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_day text := to_char(now() AT TIME ZONE public.tt_tz(), 'YYYYMMDD'); v_n integer;
BEGIN
  INSERT INTO public.ref_counters(scope, period, value) VALUES ('booking_day', v_day, 1)
  ON CONFLICT (scope, period) DO UPDATE SET value = public.ref_counters.value + 1 RETURNING value INTO v_n;
  RETURN 'TT-' || v_day || '-' || CASE WHEN v_n < 100 THEN lpad(v_n::text, 2, '0') ELSE v_n::text END;
END $$;

DROP FUNCTION public.visit_charge();
CREATE FUNCTION public.visit_charge(p_urgent boolean DEFAULT false) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce((SELECT round(CASE WHEN p_urgent THEN urgent_amount_paise ELSE amount_paise END / 100.0, 2) FROM public.visit_fee_config WHERE id), 0);
$$;

-- ---------------------------------------------------------------------------
-- 2. Which Pro can do what, when
-- ---------------------------------------------------------------------------
-- Every decision about a booking is made by somebody it doesn't belong to. The
-- functions that decide call this; the triggers on the money tables back it up.
CREATE FUNCTION public.tt_not_own(p_booking_id uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.bookings WHERE id = p_booking_id AND customer_id = auth.uid()) THEN
    RAISE EXCEPTION 'This is your own job. Ask another team member to do this.' USING ERRCODE = 'P0001';
  END IF;
END $$;
SELECT public.tt_patch('public.set_amount_payable', '  IF length(trim(coalesce(p_reason', '  PERFORM public.tt_not_own(p_booking_id);
  IF length(trim(coalesce(p_reason');
SELECT public.tt_patch('public.void_payment', '  IF t.status <> ''succeeded'' THEN', '  PERFORM public.tt_not_own((SELECT booking_id FROM public.payments WHERE id = t.payment_id));
  IF t.status <> ''succeeded'' THEN');
SELECT public.tt_patch('public.resolve_visit_fee', '  SELECT * INTO f FROM public.visit_fees WHERE id = p_fee_id FOR UPDATE;', '  PERFORM public.tt_not_own(b.id);
  SELECT * INTO f FROM public.visit_fees WHERE id = p_fee_id FOR UPDATE;');
SELECT public.tt_patch('public.create_revisit', '  IF c.booking_id IS NULL THEN', '  PERFORM public.tt_not_own(c.booking_id);
  IF c.booking_id IS NULL THEN');
SELECT public.tt_patch('public.submit_estimate', '  IF b.status NOT IN (''arrived''', '  PERFORM public.tt_not_own(b.id);
  IF b.status NOT IN (''arrived''');
-- On a complaint of their own, staff are a customer like any other.
SELECT public.tt_patch('public.update_complaint', 'v_owner := c.customer_id = auth.uid();', 'v_owner := c.customer_id = auth.uid(); v_office := v_office AND NOT v_owner;');

CREATE FUNCTION public.tt_pro_in_area(p public.pros, p_pincode text, p_lat numeric, p_lng numeric) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce((p_lat IS NOT NULL AND p.base_lat IS NOT NULL AND public.tt_distance_km(p_lat, p_lng, p.base_lat, p.base_lng) <= p.radius_km)
    OR p_pincode = p.base_pincode OR p_pincode = ANY (p.service_pincodes), false);
$$;
-- Taking jobs, has the skill, covers the place, and is cleared by a society.
CREATE FUNCTION public.tt_pro_covers(p public.pros, p_category uuid, p_pincode text, p_lat numeric, p_lng numeric, p_society uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p.status = 'approved' AND p.availability = 'available'
    AND EXISTS (SELECT 1 FROM public.pro_skills k WHERE k.pro_id = p.id AND k.category_id = p_category)
    AND public.tt_pro_in_area(p, p_pincode, p_lat, p_lng)
    AND public.tt_pro_cleared(p.id, p_society);
$$;

-- No other job close enough to clash: each job takes its usual time plus the
-- travel buffer before the next one can start.
CREATE FUNCTION public.tt_pro_free(p_pro_id uuid, p_start timestamptz, p_minutes integer, p_exclude uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.bookings o JOIN public.service_categories c ON c.id = o.category_id, public.app_settings s
    WHERE s.id AND o.pro_id = p_pro_id AND o.id IS DISTINCT FROM p_exclude
      AND o.status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval')
      AND o.preferred_start < p_start + make_interval(mins => p_minutes + s.travel_buffer_minutes)
      AND p_start < greatest(o.preferred_start + make_interval(mins => c.estimated_duration_minutes), CASE WHEN o.status <> 'assigned' THEN now() END) + make_interval(mins => s.travel_buffer_minutes))
    AND NOT EXISTS (SELECT 1 FROM public.pro_leaves l WHERE l.pro_id = p_pro_id AND (p_start AT TIME ZONE public.tt_tz())::date BETWEEN l.starts_on AND l.ends_on);
$$;

-- How many more requests one start time can take. NULL: no approved Pro covers
-- this service and place yet, so only the overall limit applies and our team is told.
CREATE FUNCTION public.tt_slot_room(p_start timestamptz, p_category uuid, p_pincode text, p_lat numeric, p_lng numeric, p_society uuid, p_customer uuid, p_exclude uuid) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_min integer; v_buf integer; v_ids uuid[]; v_free integer; v_wait integer;
BEGIN
  SELECT estimated_duration_minutes INTO v_min FROM public.service_categories WHERE id = p_category;
  SELECT travel_buffer_minutes INTO v_buf FROM public.app_settings WHERE id;
  SELECT array_agg(p.id) INTO v_ids FROM public.pros p WHERE p.status = 'approved' AND p.availability = 'available' AND p.user_id IS DISTINCT FROM p_customer
    AND public.tt_pro_covers(p, p_category, p_pincode, p_lat, p_lng, p_society);
  IF v_ids IS NULL THEN RETURN NULL; END IF;
  SELECT count(*) INTO v_free FROM unnest(v_ids) x WHERE public.tt_pro_free(x, p_start, v_min, p_exclude);
  -- Requests waiting for approval will need one of the same Pros.
  SELECT count(*) INTO v_wait FROM public.bookings b WHERE b.status = 'open' AND b.category_id = p_category AND b.id IS DISTINCT FROM p_exclude
    AND b.preferred_start < p_start + make_interval(mins => v_min + v_buf) AND p_start < b.preferred_start + make_interval(mins => v_min + v_buf)
    AND EXISTS (SELECT 1 FROM public.pros p WHERE p.id = ANY (v_ids) AND public.tt_pro_covers(p, b.category_id, b.pincode, b.lat, b.lng, b.society_id));
  RETURN greatest(v_free - v_wait, 0);
END $$;

DROP FUNCTION public.booking_slots(date, integer);
CREATE FUNCTION public.booking_slots(p_from date, p_days integer DEFAULT 14, p_category_id uuid DEFAULT NULL, p_address_id uuid DEFAULT NULL, p_society_id uuid DEFAULT NULL, p_booking_id uuid DEFAULT NULL)
RETURNS TABLE(day date, slot time, available boolean, reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  s public.app_settings := public.tt_settings();
  v_today date := (now() AT TIME ZONE s.timezone)::date;
  d date; t time; v_start timestamptz; v_taken integer;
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
  FOR d IN SELECT generate_series(greatest(p_from, v_today), least(p_from + least(p_days, 31) - 1, v_today + s.booking_horizon_days), interval '1 day')::date LOOP
    IF NOT (extract(isodow FROM d)::smallint = ANY (s.working_days)) THEN
      day := d; slot := NULL; available := false; reason := 'closed'; RETURN NEXT; CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM public.holidays h WHERE h.holiday_on = d) THEN
      day := d; slot := NULL; available := false; reason := 'holiday'; RETURN NEXT; CONTINUE;
    END IF;
    t := s.work_start;
    WHILE t + make_interval(mins => s.slot_minutes) <= s.work_end LOOP
      v_start := (d + t) AT TIME ZONE s.timezone;
      day := d; slot := t;
      IF v_start <= now() + make_interval(mins => s.slot_lead_minutes) THEN
        available := false; reason := 'past';
      ELSE
        SELECT count(*) INTO v_taken FROM public.bookings o
        WHERE o.preferred_start = v_start AND o.status <> 'cancelled' AND o.priority <> 'emergency' AND o.id IS DISTINCT FROM p_booking_id;
        available := v_taken < s.max_bookings_per_slot
          AND (v_cat IS NULL OR v_pin IS NULL OR coalesce(public.tt_slot_room(v_start, v_cat, v_pin, v_lat, v_lng, v_soc, v_cust, p_booking_id), 1) > 0);
        reason := CASE WHEN NOT available THEN 'full' END;
      END IF;
      RETURN NEXT;
      t := t + make_interval(mins => s.slot_minutes);
      EXIT WHEN t = '00:00'::time;
    END LOOP;
  END LOOP;
END $$;

-- The same rules again when a request is saved. One request per day is checked
-- at a time, so two people can't both get the last place.
DROP FUNCTION public.tt_check_slot(date, time, uuid);
CREATE FUNCTION public.tt_check_slot(p_date date, p_slot time, p_exclude uuid DEFAULT NULL, p_category uuid DEFAULT NULL, p_pincode text DEFAULT NULL, p_lat numeric DEFAULT NULL, p_lng numeric DEFAULT NULL, p_society uuid DEFAULT NULL, p_customer uuid DEFAULT NULL) RETURNS tstzrange
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE s public.app_settings := public.tt_settings(); v_today date := (now() AT TIME ZONE s.timezone)::date; v_start timestamptz; v_taken integer;
BEGIN
  IF p_date IS NULL OR p_slot IS NULL THEN RAISE EXCEPTION 'Choose a date and time for the visit.' USING ERRCODE = 'P0001'; END IF;
  IF p_date < v_today OR p_date > v_today + s.booking_horizon_days THEN
    RAISE EXCEPTION 'Choose a date within the next % days.', s.booking_horizon_days USING ERRCODE = 'P0001';
  END IF;
  IF NOT (extract(isodow FROM p_date)::smallint = ANY (s.working_days)) THEN RAISE EXCEPTION 'We do not schedule visits on that day.' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public.holidays h WHERE h.holiday_on = p_date) THEN RAISE EXCEPTION 'That day is a holiday. Please choose another day.' USING ERRCODE = 'P0001'; END IF;
  IF p_slot < s.work_start OR p_slot + make_interval(mins => s.slot_minutes) > s.work_end
     OR (extract(epoch FROM (p_slot - s.work_start))::integer / 60) % s.slot_minutes <> 0 THEN
    RAISE EXCEPTION 'That time slot is not available.' USING ERRCODE = 'P0001';
  END IF;
  v_start := (p_date + p_slot) AT TIME ZONE s.timezone;
  IF v_start <= now() + make_interval(mins => s.slot_lead_minutes) THEN RAISE EXCEPTION 'That time has already passed or is too soon. Please choose a later slot.' USING ERRCODE = 'P0001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('tt_day:' || p_date::text, 0));
  SELECT count(*) INTO v_taken FROM public.bookings b
  WHERE b.preferred_start = v_start AND b.status <> 'cancelled' AND b.priority <> 'emergency' AND b.id IS DISTINCT FROM p_exclude;
  IF v_taken >= s.max_bookings_per_slot
     OR (p_category IS NOT NULL AND coalesce(public.tt_slot_room(v_start, p_category, p_pincode, p_lat, p_lng, p_society, p_customer, p_exclude), 1) <= 0) THEN
    RAISE EXCEPTION 'That slot is fully booked. Please choose another time.' USING ERRCODE = 'P0001';
  END IF;
  RETURN tstzrange(v_start, v_start + make_interval(mins => s.slot_minutes), '[)');
END $$;

-- For our team: how full each slot of a day is.
CREATE FUNCTION public.slot_capacity(p_date date) RETURNS TABLE(slot time, booked integer, waiting integer, urgent integer, pros_free integer, pros_total integer, max_bookings integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE s public.app_settings := public.tt_settings(); t time; v_from timestamptz; v_to timestamptz;
BEGIN
  IF NOT public.has_permission('bookings.view_all') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_date IS NULL OR NOT (extract(isodow FROM p_date)::smallint = ANY (s.working_days)) OR EXISTS (SELECT 1 FROM public.holidays WHERE holiday_on = p_date) THEN RETURN; END IF;
  t := s.work_start;
  WHILE t + make_interval(mins => s.slot_minutes) <= s.work_end LOOP
    v_from := (p_date + t) AT TIME ZONE s.timezone; v_to := v_from + make_interval(mins => s.slot_minutes);
    slot := t; max_bookings := s.max_bookings_per_slot;
    SELECT count(*) FILTER (WHERE b.priority <> 'emergency'), count(*) FILTER (WHERE b.status = 'open'), count(*) FILTER (WHERE b.priority = 'emergency')
      INTO booked, waiting, urgent FROM public.bookings b WHERE b.status <> 'cancelled' AND b.preferred_start >= v_from AND b.preferred_start < v_to;
    SELECT count(*), count(*) FILTER (WHERE public.tt_pro_free(p.id, v_from, s.slot_minutes, NULL)) INTO pros_total, pros_free
      FROM public.pros p WHERE p.status = 'approved' AND p.availability = 'available' AND public.tt_pro_cleared(p.id, NULL);
    RETURN NEXT;
    t := t + make_interval(mins => s.slot_minutes);
    EXIT WHEN t = '00:00'::time;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Addresses and the request
-- ---------------------------------------------------------------------------
DROP FUNCTION public.save_address(uuid, text, text, text, text, text, text, text, text, text, text, numeric, numeric, public.location_source, boolean);
CREATE FUNCTION public.save_address(p_id uuid, p_label text, p_contact_name text, p_contact_phone text, p_line1 text, p_line2 text, p_landmark text, p_area text, p_city text, p_state text, p_pincode text, p_lat numeric, p_lng numeric, p_source public.location_source, p_make_default boolean DEFAULT false, p_flat_no text DEFAULT NULL, p_building text DEFAULT NULL, p_society_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $_$
DECLARE v_id uuid; v_first boolean; v_flat text := nullif(trim(coalesce(p_flat_no, '')), ''); v_bld text := nullif(trim(coalesce(p_building, '')), '');
  -- Screens and receipts that show one line keep working.
  v_line1 text := coalesce(v_flat || ', ' || v_bld, trim(p_line1));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF (v_flat IS NULL) <> (v_bld IS NULL) THEN RAISE EXCEPTION 'Enter both the flat or house number and the building name or number.' USING ERRCODE = 'P0001'; END IF;
  IF (p_lat IS NULL) <> (p_lng IS NULL) THEN RAISE EXCEPTION 'Location is incomplete.' USING ERRCODE = 'P0001'; END IF;
  IF p_lat IS NOT NULL AND (p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180) THEN RAISE EXCEPTION 'Location is not valid.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(p_pincode, '') !~ '^[1-9][0-9]{5}$' THEN RAISE EXCEPTION 'Enter a valid 6-digit pincode.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(p_contact_phone, '') !~ '^\+[1-9][0-9]{7,14}$' THEN RAISE EXCEPTION 'Enter a valid phone number.' USING ERRCODE = 'P0001'; END IF;
  IF p_society_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.society WHERE id = p_society_id AND is_active AND pincode = p_pincode) THEN
    RAISE EXCEPTION 'That society isn''t at this pincode.' USING ERRCODE = 'P0001';
  END IF;
  SELECT NOT EXISTS (SELECT 1 FROM public.addresses WHERE user_id = auth.uid() AND deleted_at IS NULL) INTO v_first;
  IF p_id IS NULL AND (SELECT count(*) FROM public.addresses WHERE user_id = auth.uid() AND deleted_at IS NULL) >= 10 THEN
    RAISE EXCEPTION 'You can save up to 10 addresses.' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(p_make_default, false) OR v_first THEN
    UPDATE public.addresses SET is_default = false WHERE user_id = auth.uid() AND is_default AND id IS DISTINCT FROM p_id;
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.addresses(user_id, label, contact_name, contact_phone, line1, line2, landmark, area, city, state, pincode,
      lat, lng, location_source, is_default, flat_no, building, society_id)
    VALUES (auth.uid(), coalesce(nullif(trim(p_label), ''), 'Home'), trim(p_contact_name), p_contact_phone, v_line1,
      nullif(trim(p_line2), ''), nullif(trim(p_landmark), ''), trim(p_area), trim(p_city), nullif(trim(p_state), ''), p_pincode,
      round(p_lat, 6), round(p_lng, 6), CASE WHEN p_lat IS NULL THEN 'none' ELSE coalesce(nullif(p_source, 'none'), 'map') END,
      coalesce(p_make_default, false) OR v_first, v_flat, v_bld, p_society_id)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.addresses SET label = coalesce(nullif(trim(p_label), ''), 'Home'), contact_name = trim(p_contact_name),
      contact_phone = p_contact_phone, line1 = v_line1, line2 = nullif(trim(p_line2), ''), landmark = nullif(trim(p_landmark), ''),
      area = trim(p_area), city = trim(p_city), state = nullif(trim(p_state), ''), pincode = p_pincode,
      lat = round(p_lat, 6), lng = round(p_lng, 6),
      location_source = CASE WHEN p_lat IS NULL THEN 'none' ELSE coalesce(nullif(p_source, 'none'), 'map') END,
      is_default = is_default OR coalesce(p_make_default, false), flat_no = v_flat, building = v_bld, society_id = p_society_id
    WHERE id = p_id AND user_id = auth.uid() AND deleted_at IS NULL
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  END IF;
  RETURN v_id;
END $_$;

-- Tells our team a request needs approving. Returns how many approved Pros could take it.
CREATE FUNCTION public.tt_request_assignment(p_booking_id uuid, p_why text DEFAULT 'New request') RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_cat text; v_min integer; v_n integer; v_closed text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF b.status <> 'open' THEN RETURN 0; END IF;
  SELECT name, estimated_duration_minutes INTO v_cat, v_min FROM public.service_categories WHERE id = b.category_id;
  SELECT name INTO v_closed FROM public.society WHERE id = b.society_id AND NOT is_active;
  IF v_closed IS NOT NULL THEN
    -- Nobody is cleared for a closed society, and nothing moves by itself.
    PERFORM public.tt_alert_staff('bookings.assign', 'booking.society_closed', CASE WHEN b.priority = 'emergency' THEN 'URGENT: ' ELSE '' END || b.reference || ' needs a decision: ' || v_closed || ' has closed',
      concat_ws('. ', v_cat, b.address->>'area', public.tt_fmt_when(b.preferred_start), 'Open it and decide whether another society''s Pro may take it') || '.',
      '/admin/jobs/' || b.id, 'bookings', b.id, 'booking.society_closed:' || b.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
    RETURN 0;
  END IF;
  SELECT count(*) INTO v_n FROM public.pros p WHERE p.status = 'approved' AND p.user_id <> b.customer_id
    AND public.tt_pro_covers(p, b.category_id, b.pincode, b.lat, b.lng, b.society_id) AND public.tt_pro_free(p.id, b.preferred_start, v_min, b.id)
    AND NOT EXISTS (SELECT 1 FROM public.booking_pro_exclusions x WHERE x.booking_id = b.id AND x.pro_id = p.id);
  PERFORM public.tt_alert_staff('bookings.assign', 'booking.requested',
    CASE WHEN b.priority = 'emergency' THEN 'URGENT: ' ELSE '' END || p_why || ' ' || b.reference || ' (' || v_cat || ')',
    concat_ws('. ', b.address->>'area', public.tt_fmt_when(b.preferred_start), CASE WHEN v_n = 0 THEN 'No approved Pro is free for this one' ELSE 'Approve it and choose a Pro' END) || '.',
    '/admin/jobs/' || b.id, 'bookings', b.id, 'booking.requested:' || b.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  RETURN v_n;
END $$;

-- A finished visit has to be rated. That never stops somebody asking for help;
-- it is needed before they pay for the next visit and before a Pro sets off.
-- Only visits that ended before the new booking was made count, so nothing gets
-- stuck halfway. A free revisit is about the old job and doesn't wait.
CREATE FUNCTION public.tt_rating_due(p_booking_id uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT x.id FROM public.bookings b JOIN public.bookings x ON x.customer_id = b.customer_id AND x.id <> b.id AND x.closed_at < b.created_at
  WHERE b.id = p_booking_id AND b.flow = 2 AND b.revisit_of IS NULL AND x.flow = 2 AND x.status = 'closed' AND x.pro_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.reviews r WHERE r.booking_id = x.id)
  ORDER BY x.closed_at LIMIT 1;
$$;
CREATE FUNCTION public.tt_require_rating(p_booking_id uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_ref text;
BEGIN
  SELECT reference INTO v_ref FROM public.bookings WHERE id = public.tt_rating_due(p_booking_id);
  IF v_ref IS NOT NULL THEN RAISE EXCEPTION 'The last visit (%) has to be rated by the customer before this one can go ahead. It takes a few seconds.', v_ref USING ERRCODE = 'P0001'; END IF;
END $$;
-- For the screens: which visit is waiting for a rating, for one booking or, without one, for the caller.
CREATE FUNCTION public.rating_due(p_booking_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('id', x.id, 'reference', x.reference, 'service', c.name, 'pro', p.full_name, 'closed_at', x.closed_at)
  FROM public.bookings x JOIN public.service_categories c ON c.id = x.category_id LEFT JOIN public.pros p ON p.id = x.pro_id
  WHERE CASE WHEN p_booking_id IS NULL THEN x.customer_id = auth.uid() AND x.flow = 2 AND x.status = 'closed' AND x.pro_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.reviews r WHERE r.booking_id = x.id)
    ELSE x.id = public.tt_rating_due(p_booking_id) AND (x.customer_id = auth.uid() OR public.has_permission('bookings.view_all')) END
  ORDER BY x.closed_at LIMIT 1;
$$;

DROP FUNCTION public.create_booking(uuid, uuid, uuid, text, public.booking_priority, date, time, uuid, numeric);
CREATE FUNCTION public.create_booking(p_address_id uuid, p_category_id uuid, p_subcategory_id uuid, p_description text, p_priority public.booking_priority DEFAULT 'normal', p_date date DEFAULT NULL, p_slot time DEFAULT NULL, p_idempotency_key uuid DEFAULT NULL, p_accepted_visit_fee numeric DEFAULT NULL, p_photos text[] DEFAULT NULL, p_society_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'storage' AS $$
DECLARE
  a public.addresses%ROWTYPE; c public.service_categories%ROWTYPE; s public.app_settings := public.tt_settings(); cfg public.visit_fee_config%ROWTYPE;
  v_range tstzrange; v_price record; v_ref text; v_dup text; b public.bookings%ROWTYPE; v_pros integer; o record; v_path text;
  v_urgent boolean := p_priority = 'emergency'; v_fee numeric := public.visit_charge(p_priority = 'emergency'); v_text text := trim(coalesce(p_description, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  -- One booking at a time per customer; a retry with the same key returns the
  -- first booking instead of making another.
  PERFORM pg_advisory_xact_lock(hashtextextended('tt_booking:' || auth.uid()::text, 0));
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO b FROM public.bookings WHERE customer_id = auth.uid() AND idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN jsonb_build_object('id', b.id, 'reference', b.reference, 'repeat', true); END IF;
    IF EXISTS (SELECT 1 FROM public.bookings WHERE id = p_idempotency_key) THEN RAISE EXCEPTION 'Please start the booking again.' USING ERRCODE = 'P0001'; END IF;
  END IF;
  IF p_priority NOT IN ('normal', 'emergency') THEN RAISE EXCEPTION 'Choose a standard or an urgent visit.' USING ERRCODE = 'P0001'; END IF;
  -- The charge itself always comes from the server; the caller only proves the
  -- customer was shown the current amount.
  IF v_fee > 0 AND p_accepted_visit_fee IS DISTINCT FROM v_fee THEN
    RAISE EXCEPTION 'A visit charge of ₹% applies. Refresh the page, check it and book again.', trim_scale(v_fee) USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO a FROM public.addresses WHERE id = p_address_id AND user_id = auth.uid() AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose one of your saved addresses.' USING ERRCODE = 'P0001'; END IF;
  IF a.flat_no IS NULL OR a.building IS NULL THEN
    RAISE EXCEPTION 'Add your flat or house number and your building name or number to this address.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.service_areas WHERE pincode = a.pincode AND is_active) THEN
    RAISE EXCEPTION 'We do not serve pincode % yet.', a.pincode USING ERRCODE = 'P0001';
  END IF;
  IF p_society_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.society WHERE id = p_society_id AND is_active AND pincode = a.pincode) THEN
    RAISE EXCEPTION 'That society isn''t at this address. Choose again.' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO c FROM public.service_categories WHERE id = p_category_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'That service is not available.' USING ERRCODE = 'P0001'; END IF;
  IF p_subcategory_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.service_subcategories WHERE id = p_subcategory_id AND category_id = c.id AND is_active) THEN
    RAISE EXCEPTION 'Choose an issue type from the list.' USING ERRCODE = 'P0001';
  END IF;
  IF length(v_text) > 2000 THEN RAISE EXCEPTION 'Keep the description under 2000 characters.' USING ERRCODE = 'P0001'; END IF;
  IF length(v_text) < 10 THEN RAISE EXCEPTION 'Tell us a little more about the problem (at least 10 characters).' USING ERRCODE = 'P0001'; END IF;
  IF p_idempotency_key IS NULL OR coalesce(cardinality(p_photos), 0) = 0 THEN RAISE EXCEPTION 'Add at least one photo of the problem.' USING ERRCODE = 'P0001'; END IF;
  IF cardinality(p_photos) > 6 THEN RAISE EXCEPTION 'Add up to 6 photos.' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.bookings WHERE customer_id = auth.uid() AND created_at > now() - interval '1 day') >= 15 THEN
    RAISE EXCEPTION 'Too many requests today. Please contact support.' USING ERRCODE = 'P0001';
  END IF;
  SELECT reference INTO v_dup FROM public.bookings
  WHERE customer_id = auth.uid() AND address_id = a.id AND category_id = c.id AND subcategory_id IS NOT DISTINCT FROM p_subcategory_id
    AND (EXISTS (SELECT 1 FROM public.service_subcategories x WHERE x.id = p_subcategory_id AND NOT x.is_other) OR lower(description) = lower(v_text))
    AND status NOT IN ('closed', 'cancelled') AND created_at > now() - interval '10 minutes' LIMIT 1;
  IF v_dup IS NOT NULL THEN RAISE EXCEPTION 'You posted this job a moment ago (%).', v_dup USING ERRCODE = 'P0001'; END IF;
  IF v_urgent THEN
    IF NOT (s.emergency_enabled AND c.allow_emergency) THEN RAISE EXCEPTION 'Urgent visits are not available for this service.' USING ERRCODE = 'P0001'; END IF;
    v_range := tstzrange(now(), now() + make_interval(mins => c.estimated_duration_minutes), '[)');
  ELSE
    v_range := public.tt_check_slot(p_date, p_slot, NULL, c.id, a.pincode, a.lat, a.lng, p_society_id, auth.uid());
  END IF;

  SELECT * INTO v_price FROM public.tt_price_for(c.id, p_subcategory_id);
  SELECT * INTO cfg FROM public.visit_fee_config WHERE id;
  v_ref := public.tt_next_booking_reference();
  INSERT INTO public.bookings(id, reference, customer_id, address_id, address, pincode, lat, lng, society_id, category_id, subcategory_id,
    description, priority, status, preferred_start, preferred_end, pricing_type, base_amount, idempotency_key, visit_fee, flow)
  VALUES (p_idempotency_key, v_ref, auth.uid(), a.id,
    jsonb_build_object('label', a.label, 'contact_name', a.contact_name, 'contact_phone', a.contact_phone, 'flat_no', a.flat_no, 'building', a.building, 'line1', a.line1,
      'line2', a.line2, 'landmark', a.landmark, 'area', a.area, 'city', a.city, 'state', a.state, 'pincode', a.pincode,
      'society', (SELECT name FROM public.society WHERE id = p_society_id)),
    a.pincode, a.lat, a.lng, p_society_id, c.id, p_subcategory_id, v_text, p_priority, 'open', lower(v_range), upper(v_range),
    coalesce(v_price.pricing_type, 'quotation'), coalesce(v_price.amount, 0), p_idempotency_key, v_fee, 2)
  RETURNING * INTO b;
  INSERT INTO public.booking_fee_splits(booking_id, platform_paise, pro_paise, is_urgent)
  VALUES (b.id, CASE WHEN v_urgent THEN cfg.urgent_platform_paise ELSE cfg.platform_paise END, CASE WHEN v_urgent THEN cfg.urgent_pro_paise ELSE cfg.pro_paise END, v_urgent);
  FOREACH v_path IN ARRAY p_photos LOOP
    SELECT * INTO o FROM storage.objects so WHERE so.bucket_id = 'booking-media' AND so.name = v_path AND coalesce(so.owner_id, so.owner::text) = auth.uid()::text;
    IF NOT FOUND OR split_part(v_path, '/', 1) <> b.id::text THEN RAISE EXCEPTION 'A photo did not upload. Remove it and add it again.' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO public.booking_attachments(booking_id, kind, storage_path, mime_type, size_bytes, uploaded_by)
    VALUES (b.id, 'issue', v_path, coalesce(o.metadata->>'mimetype', 'image/jpeg'), greatest(coalesce((o.metadata->>'size')::integer, 1), 1), auth.uid());
  END LOOP;
  UPDATE public.addresses SET society_id = p_society_id WHERE id = a.id AND society_id IS DISTINCT FROM p_society_id;

  PERFORM public.tt_booking_history(b, NULL, 'created', NULL);
  v_pros := public.tt_request_assignment(b.id);
  PERFORM public.tt_audit('booking.created', 'bookings', b.id, jsonb_build_object('reference', v_ref, 'priority', p_priority, 'pros_free', v_pros));
  RETURN jsonb_build_object('id', b.id, 'reference', v_ref);
END $$;

-- ---------------------------------------------------------------------------
-- 4. Our team approves, rejects, moves
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.start_booking_review(p_booking_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.has_permission('bookings.assign') OR public.has_permission('bookings.manage')) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  UPDATE public.bookings SET review_started_at = now() WHERE id = p_booking_id AND status = 'open' AND review_started_at IS NULL AND customer_id <> auth.uid();
  IF FOUND THEN PERFORM public.tt_audit('booking.review_started', 'bookings', p_booking_id, '{}'); END IF;
END $$;

CREATE OR REPLACE FUNCTION public.assign_booking(p_booking_id uuid, p_pro_id uuid, p_note text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; p public.pros%ROWTYPE; v_from public.booking_status; v_prev uuid; u uuid; v_min integer; v_pay text; v_fee text; v_society text; v_rate text;
BEGIN
  IF NOT public.has_permission('bookings.assign') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.pros WHERE id = p_pro_id FOR NO KEY UPDATE;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  IF b.status NOT IN ('open', 'assigned') THEN
    RAISE EXCEPTION 'This job can no longer be reassigned: it is "%".', public.tt_status_label(b.status) USING ERRCODE = 'P0001';
  END IF;
  IF b.customer_id = auth.uid() THEN RAISE EXCEPTION 'This is your own job. Ask another team member to do this.' USING ERRCODE = 'P0001'; END IF;
  IF p.id IS NULL OR p.status <> 'approved' THEN RAISE EXCEPTION 'Choose an approved Pro.' USING ERRCODE = 'P0001'; END IF;
  IF p.user_id = b.customer_id THEN RAISE EXCEPTION 'A Pro cannot be given their own job.' USING ERRCODE = 'P0001'; END IF;
  IF b.pro_id = p.id THEN RETURN; END IF;
  SELECT name INTO v_society FROM public.society WHERE id = b.society_id AND NOT is_active;
  IF v_society IS NOT NULL THEN
    RAISE EXCEPTION '% has closed. Decide first whether a Pro from another society may take this booking.', v_society USING ERRCODE = 'P0001';
  END IF;
  -- After such a decision the Pro must at least serve the customer's area.
  IF b.original_society_id IS NOT NULL AND NOT public.tt_pro_in_area(p, b.pincode, b.lat, b.lng) THEN
    RAISE EXCEPTION '% does not work in this customer''s area.', p.full_name USING ERRCODE = 'P0001';
  END IF;
  IF b.flow = 2 AND NOT public.tt_pro_cleared(p.id, b.society_id) THEN
    SELECT name INTO v_society FROM public.society WHERE id = b.society_id;
    RAISE EXCEPTION '% is not approved by %.', p.full_name, coalesce(v_society, 'a society yet') USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pro_skills k WHERE k.pro_id = p.id AND k.category_id = b.category_id) THEN
    RAISE EXCEPTION '% does not offer this service.', p.full_name USING ERRCODE = 'P0001';
  END IF;
  SELECT estimated_duration_minutes INTO v_min FROM public.service_categories WHERE id = b.category_id;
  IF b.flow = 2 AND b.status = 'open' THEN
    IF b.priority = 'emergency' THEN
      -- An urgent visit starts when it is approved, not when it was asked for.
      b.preferred_start := now(); b.preferred_end := now() + make_interval(mins => v_min);
    ELSIF b.preferred_end <= now() THEN
      RAISE EXCEPTION 'The requested time has passed. Agree a new time with the customer and change it first.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.pro_leaves l WHERE l.pro_id = p.id AND (b.preferred_start AT TIME ZONE public.tt_tz())::date BETWEEN l.starts_on AND l.ends_on) THEN
    RAISE EXCEPTION '% is on leave that day.', p.full_name USING ERRCODE = 'P0001';
  END IF;
  IF b.flow = 2 AND NOT public.tt_pro_free(p.id, b.preferred_start, v_min, b.id) THEN
    RAISE EXCEPTION '% already has a job at that time, or too close to it to get there.', p.full_name USING ERRCODE = 'P0001';
  END IF;
  v_from := b.status; v_prev := b.pro_id;
  v_pay := CASE WHEN b.flow = 1 OR b.visit_payment_status <> 'not_due' THEN b.visit_payment_status WHEN b.visit_fee > 0 THEN 'due' ELSE 'not_due' END;
  BEGIN
    UPDATE public.bookings SET status = 'assigned', pro_id = p.id, claimed_at = now(), assigned_by = auth.uid(), approved_at = coalesce(approved_at, now()),
      review_started_at = coalesce(review_started_at, now()), visit_payment_status = v_pay, preferred_start = b.preferred_start, preferred_end = b.preferred_end,
      offered_pro_id = NULL, offer_expires_at = NULL, missed_alerted_at = NULL
    WHERE id = b.id RETURNING * INTO b;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION '% already has a job at that time.', p.full_name USING ERRCODE = 'P0001';
  END;
  IF v_prev IS NOT NULL THEN
    INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (b.id, v_prev, 'reassigned by staff') ON CONFLICT DO NOTHING;
    SELECT user_id INTO u FROM public.pros WHERE id = v_prev;
    PERFORM public.tt_notify(u, 'booking.unassigned', b.reference || ': job reassigned', 'This job has been given to another Pro.',
      '/pro', 'bookings', b.id, 'unassigned:' || b.id || ':' || v_prev || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  END IF;
  PERFORM public.tt_booking_history(b, v_from, CASE WHEN v_prev IS NULL THEN 'approved' ELSE 'reassigned' END, p.full_name || ' will handle your request.');
  IF nullif(trim(p_note), '') IS NOT NULL THEN PERFORM public.tt_booking_history(b, b.status, 'assign_note', trim(p_note), false); END IF;
  v_fee := '₹' || trim_scale(b.visit_fee);
  SELECT reference INTO v_rate FROM public.bookings WHERE id = public.tt_rating_due(b.id);
  PERFORM public.tt_notify_booking(b.id, 'booking.assigned', 'New job ' || b.reference,
    'Visit ' || CASE WHEN b.priority = 'emergency' THEN 'as soon as possible' ELSE public.tt_fmt_when(b.preferred_start) END || '. ' || CASE WHEN v_pay IN ('due', 'checking') THEN 'Wait: we will tell you when the customer''s visit charge is confirmed. Set off only after that.' ELSE 'You can set off when it is time.' END, false, false, true);
  PERFORM public.tt_notify_booking(b.id, 'booking.assigned', b.reference || CASE WHEN v_rate IS NOT NULL THEN ': approved. Rate your last visit to continue' WHEN v_pay = 'due' THEN ': approved. Pay ' || v_fee || ' to confirm the visit' ELSE ': your Pro is ' || p.full_name END,
    p.full_name || ' will visit ' || CASE WHEN b.priority = 'emergency' THEN 'as soon as possible' ELSE public.tt_fmt_when(b.preferred_start) END || '.' || CASE WHEN v_rate IS NOT NULL THEN ' First rate ' || v_rate || '. It takes a few seconds.' ELSE '' END || CASE WHEN v_pay = 'due' THEN ' They set off once your UPI payment is confirmed. From now on, ask us if you need to cancel.' ELSE '' END, true, false, false);
  PERFORM public.tt_audit(CASE WHEN v_from = 'open' THEN 'booking.approved' ELSE 'booking.assigned' END, 'bookings', b.id, jsonb_build_object('pro_id', p.id, 'previous_pro_id', v_prev, 'society_id', b.society_id));
END $$;

CREATE FUNCTION public.reject_booking(p_booking_id uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE;
BEGIN
  IF NOT (public.has_permission('bookings.assign') OR public.has_permission('bookings.manage')) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_not_own(b.id);
  IF b.status <> 'open' THEN RAISE EXCEPTION 'Only a request that is waiting for approval can be rejected.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 5 THEN RAISE EXCEPTION 'Give a reason. The customer will see it.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.bookings SET status = 'cancelled', cancelled_at = now(), rejected_at = now(), cancel_reason = trim(p_reason), offered_pro_id = NULL, offer_expires_at = NULL,
    visit_payment_status = CASE visit_payment_status WHEN 'paid' THEN 'refund_due' WHEN 'checking' THEN 'checking' WHEN 'due' THEN 'not_due' ELSE visit_payment_status END
  WHERE id = b.id RETURNING * INTO b;
  PERFORM public.tt_booking_history(b, 'open', 'rejected', p_reason);
  PERFORM public.tt_notify_booking(b.id, 'booking.rejected', b.reference || ': we can''t take this request', trim(p_reason) || CASE b.visit_payment_status WHEN 'refund_due' THEN ' We will refund your visit charge.'
    WHEN 'checking' THEN ' We are still checking your payment. If it reached us, we will refund it.' ELSE ' You have not been charged.' END, true, false, false);
  IF b.visit_payment_status = 'refund_due' THEN
    PERFORM public.tt_alert_staff('payments.refund', 'visit_payment.refund_due', b.reference || ': refund the visit charge', 'The request was rejected.', '/admin/jobs/' || b.id, 'bookings', b.id, 'visit_refund_due:' || b.id);
  END IF;
  PERFORM public.tt_audit('booking.rejected', 'bookings', b.id, jsonb_build_object('reason', trim(p_reason)));
END $$;

DROP FUNCTION public.tt_release_pro_jobs(uuid, text);
CREATE FUNCTION public.tt_release_pro_jobs(p_pro_id uuid, p_reason text, p_only_uncleared boolean DEFAULT false) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE j public.bookings%ROWTYPE; n integer := 0;
BEGIN
  FOR j IN SELECT * FROM public.bookings WHERE pro_id = p_pro_id AND status = 'assigned'
      AND (NOT p_only_uncleared OR (flow = 2 AND public.tt_visit_concern(p_pro_id, society_id) IS NOT NULL)) FOR UPDATE LOOP
    INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (j.id, p_pro_id, p_reason) ON CONFLICT DO NOTHING;
    PERFORM public.tt_reopen_booking(j.id);
    SELECT * INTO j FROM public.bookings WHERE id = j.id;
    PERFORM public.tt_booking_history(j, 'assigned', 'released', 'Your Pro is no longer available. We are choosing another Pro.');
    PERFORM public.tt_notify_booking(j.id, 'booking.released', j.reference || ': choosing another Pro',
      'Your Pro is no longer available. Our team is choosing another one.' || CASE WHEN j.visit_payment_status = 'paid' THEN ' Your visit charge stays paid.' ELSE '' END, true, false, false);
    PERFORM public.tt_request_assignment(j.id, 'Needs another Pro:');
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

-- When a society is switched off its approvals stop counting. Its bookings stay
-- as the customer made them. Nobody else is given them until our team decides.
CREATE FUNCTION public.tt_society_closed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m record; j public.bookings%ROWTYPE; v_open uuid[]; v_going text[];
BEGIN
  SELECT array_agg(id) INTO v_open FROM public.bookings WHERE society_id = NEW.id AND flow = 2 AND status = 'open';
  -- Visits not started yet come back; tt_request_assignment tells our team and the release tells the customer.
  FOR m IN SELECT pro_id FROM public.society_pros WHERE society_id = NEW.id AND (status = 'approved' OR recheck_since IS NOT NULL) ORDER BY pro_id LOOP
    PERFORM public.tt_release_pro_jobs(m.pro_id, 'society switched off', true);
  END LOOP;
  FOR j IN SELECT * FROM public.bookings WHERE id = ANY (v_open) ORDER BY id FOR UPDATE LOOP
    PERFORM public.tt_notify_booking(j.id, 'booking.society_closed', j.reference || ': a change to your booking', NEW.name || ' no longer works with us. Your booking is safe. Our team is checking who can come and will tell you.', true, false, false);
    PERFORM public.tt_request_assignment(j.id);
  END LOOP;
  FOR j IN SELECT * FROM public.bookings WHERE society_id = NEW.id AND flow = 2 AND status = 'open' LOOP
    PERFORM public.tt_booking_history(j, j.status, 'society_closed', NEW.name || ' has closed. Another Pro needs a decision by our team.', false);
    PERFORM public.tt_audit('booking.society_closed', 'bookings', j.id, jsonb_build_object('society_id', NEW.id, 'was_open', j.id = ANY (coalesce(v_open, '{}'))));
  END LOOP;
  -- Work under way is finished by the Pro who started it, unless our team steps in.
  SELECT array_agg(reference ORDER BY reference) INTO v_going FROM public.bookings WHERE society_id = NEW.id AND flow = 2 AND status IN ('on_the_way', 'arrived', 'in_progress', 'awaiting_approval');
  IF v_going IS NOT NULL THEN
    PERFORM public.tt_alert_staff('bookings.assign', 'society.closed_with_jobs', NEW.name || ' closed with work under way', 'These go on with the same Pro: ' || array_to_string(v_going, ', ') || '. Take one back if you need another Pro.',
      '/admin/jobs', 'society', NEW.id, 'society.closed_with_jobs:' || NEW.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_society_closed AFTER UPDATE OF is_active ON public.society FOR EACH ROW WHEN (OLD.is_active AND NOT NEW.is_active) EXECUTE FUNCTION public.tt_society_closed();

-- Our team agrees that a Pro from another society may take this booking. That
-- only opens the choice: the Pro still needs an approval from a society that is
-- open, must serve the customer's area, and is chosen by hand as always.
CREATE FUNCTION public.approve_society_change(p_booking_id uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_name text; v_reason text := trim(coalesce(p_reason, ''));
BEGIN
  IF NOT public.has_permission('bookings.assign') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  IF b.customer_id = auth.uid() THEN RAISE EXCEPTION 'This is your own job. Ask another team member to do this.' USING ERRCODE = 'P0001'; END IF;
  SELECT name INTO v_name FROM public.society WHERE id = b.society_id AND NOT is_active;
  IF v_name IS NULL OR b.status <> 'open' OR b.flow <> 2 THEN RAISE EXCEPTION 'This is only for a waiting booking whose society has closed.' USING ERRCODE = 'P0001'; END IF;
  IF length(v_reason) < 5 THEN RAISE EXCEPTION 'Say why another society''s Pro may take it.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.bookings SET original_society_id = b.society_id, society_id = NULL WHERE id = b.id RETURNING * INTO b;
  PERFORM public.tt_booking_history(b, b.status, 'society_changed', v_name || ' no longer works with us. We are choosing a Pro approved by another society who serves your area.');
  PERFORM public.tt_booking_history(b, b.status, 'society_change_note', v_reason, false);
  PERFORM public.tt_notify_booking(b.id, 'booking.society_changed', b.reference || ': a Pro from another society', v_name || ' no longer works with us, so we are choosing a Pro approved by another society who serves your area. If you would rather not, you can cancel free now.', true, false, false);
  PERFORM public.tt_audit('booking.society_change_approved', 'bookings', b.id, jsonb_build_object('from_society_id', b.original_society_id, 'reason', v_reason));
END $$;

-- Back to "waiting for approval". What the customer already paid stays paid.
CREATE FUNCTION public.tt_reopen_booking(p_booking_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.bookings SET status = 'open', flow = 2, pro_id = NULL, claimed_at = NULL, assigned_by = NULL, approved_at = NULL, unclaimed_alerted_at = NULL, missed_alerted_at = NULL,
    visit_payment_status = CASE WHEN visit_payment_status = 'due' THEN 'not_due' ELSE visit_payment_status END WHERE id = p_booking_id;
  DELETE FROM public.booking_arrival_codes WHERE booking_id = p_booking_id;
  -- Older jobs have no split yet; they get the standard one.
  INSERT INTO public.booking_fee_splits(booking_id, platform_paise, pro_paise, is_urgent)
  SELECT b.id, round(b.visit_fee * 100)::integer - round(b.visit_fee * 100 * c.pro_paise / nullif(c.amount_paise, 0))::integer, round(b.visit_fee * 100 * c.pro_paise / nullif(c.amount_paise, 0))::integer, false
  FROM public.bookings b, public.visit_fee_config c WHERE b.id = p_booking_id AND c.id AND c.amount_paise > 0 ON CONFLICT DO NOTHING;
$$;
INSERT INTO public.booking_fee_splits(booking_id, platform_paise, pro_paise, is_urgent)
SELECT b.id, round(b.visit_fee * 100)::integer - round(b.visit_fee * 100 * c.pro_paise / c.amount_paise)::integer, round(b.visit_fee * 100 * c.pro_paise / c.amount_paise)::integer, false
FROM public.bookings b, public.visit_fee_config c WHERE b.flow = 2 AND c.id AND c.amount_paise > 0;

CREATE OR REPLACE FUNCTION public.release_booking(p_booking_id uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.pros%ROWTYPE; b public.bookings%ROWTYPE;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid() FOR NO KEY UPDATE;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF p.id IS NULL OR NOT FOUND OR b.pro_id IS DISTINCT FROM p.id THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status <> 'assigned' THEN RAISE EXCEPTION 'You can only give a job back before you set off.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Tell us why you can''t do the job.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (b.id, p.id, 'released: ' || trim(p_reason)) ON CONFLICT DO NOTHING;
  PERFORM public.tt_reopen_booking(b.id);
  SELECT * INTO b FROM public.bookings WHERE id = b.id;
  UPDATE public.pros SET releases_count = releases_count + 1 WHERE id = p.id;
  PERFORM public.tt_booking_history(b, 'assigned', 'released', 'Your Pro could not make it. We are choosing another Pro.');
  PERFORM public.tt_booking_history(b, 'open', 'release_reason', p.full_name || ': ' || trim(p_reason), false);
  PERFORM public.tt_notify_booking(b.id, 'booking.released', b.reference || ': choosing another Pro',
    'Your Pro could not make it. Our team is choosing another one.' || CASE WHEN b.visit_payment_status = 'paid' THEN ' Your visit charge stays paid.' ELSE '' END, true, false, false);
  IF (SELECT count(*) FROM public.booking_pro_exclusions x WHERE x.pro_id = p.id AND x.reason LIKE 'released:%' AND x.created_at > now() - interval '24 hours') = 3 THEN
    PERFORM public.tt_alert_staff('pros.approve', 'pro.releases', p.full_name || ' gave back 3 jobs in a day', 'Talk to them before giving them more.',
      '/admin/pros/' || p.id, 'pros', p.id, 'pro.releases:' || p.id || ':' || b.id);
  END IF;
  PERFORM public.tt_request_assignment(b.id, 'Given back by ' || p.full_name || ':');
  PERFORM public.tt_audit('booking.released', 'bookings', b.id, jsonb_build_object('pro_id', p.id, 'reason', trim(p_reason)));
END $$;

-- A Pro who set off but never arrived, or can't go on. Our team takes the job
-- off them so somebody else can finish it. The visit charge stays paid.
CREATE FUNCTION public.tt_take_back(p_booking_id uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; p public.pros%ROWTYPE; v_from public.booking_status; v_share boolean;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  SELECT * INTO p FROM public.pros WHERE id = b.pro_id;
  v_from := b.status;
  -- A Pro who really came has earned this visit. That stays, whatever happens next.
  v_share := EXISTS (SELECT 1 FROM public.visit_fees WHERE booking_id = b.id AND pro_id = p.id AND status IN ('claimed', 'confirmed'));
  INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (b.id, p.id, 'taken back by staff') ON CONFLICT DO NOTHING;
  UPDATE public.booking_estimates SET status = 'superseded' WHERE booking_id = b.id AND status = 'pending';
  PERFORM public.tt_reopen_booking(b.id);
  SELECT * INTO b FROM public.bookings WHERE id = b.id;
  PERFORM public.tt_booking_history(b, v_from, 'released', 'Your Pro could not finish this visit. We are choosing another Pro.');
  PERFORM public.tt_booking_history(b, b.status, 'release_reason', 'Taken back from ' || p.full_name || ': ' || p_reason || CASE WHEN v_share THEN ' (keeps the share for this visit)' ELSE '' END, false);
  PERFORM public.tt_notify_booking(b.id, 'booking.released', b.reference || ': choosing another Pro',
    'Your Pro could not finish this visit. Our team is choosing another one.' || CASE WHEN b.visit_payment_status = 'paid' THEN ' Your visit charge stays paid.' ELSE '' END, true, false, false);
  PERFORM public.tt_notify(p.user_id, 'booking.unassigned', b.reference || ': job taken back', 'Our team has taken this job back.' || CASE WHEN v_share THEN ' You keep your share for the visit you made.' ELSE ' You don''t need to go.' END, '/pro', 'bookings', b.id,
    'unassigned:' || b.id || ':' || p.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  PERFORM public.tt_request_assignment(b.id, 'Needs another Pro:');
  PERFORM public.tt_audit('booking.taken_back', 'bookings', b.id, jsonb_build_object('pro_id', p.id, 'from', v_from, 'reason', p_reason, 'keeps_visit_share', v_share));
END $$;
CREATE FUNCTION public.take_back_booking(p_booking_id uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_pro uuid; v_reason text := trim(coalesce(p_reason, ''));
BEGIN
  IF NOT public.has_permission('bookings.assign') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  -- Same lock order as everywhere else: the Pro first.
  SELECT id INTO v_pro FROM public.pros WHERE id = (SELECT pro_id FROM public.bookings WHERE id = p_booking_id) FOR NO KEY UPDATE;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  IF b.customer_id = auth.uid() THEN RAISE EXCEPTION 'This is your own job. Ask another team member to do this.' USING ERRCODE = 'P0001'; END IF;
  IF b.flow <> 2 OR b.pro_id IS NULL OR b.pro_id IS DISTINCT FROM v_pro OR b.status NOT IN ('on_the_way', 'arrived', 'in_progress', 'awaiting_approval') THEN
    RAISE EXCEPTION 'A job can be taken back only after the Pro has set off and before the work is done.' USING ERRCODE = 'P0001';
  END IF;
  IF length(v_reason) < 5 THEN RAISE EXCEPTION 'Say why you are taking the job back.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_take_back(b.id, v_reason);
END $$;
-- Suspending is for when something is wrong, so it can't wait for a job to end.
-- The job is taken back at once. (Jobs from before this update are finished by hand.)
SELECT public.tt_patch('public.review_pro',
  'IF v_to IN (''suspended'', ''deactivated'') AND EXISTS (SELECT 1 FROM public.bookings WHERE pro_id = v_pro.id', 'IF v_to IN (''suspended'', ''deactivated'') AND EXISTS (SELECT 1 FROM public.bookings WHERE pro_id = v_pro.id AND (flow = 1 OR v_to = ''deactivated'')',
  '    PERFORM public.tt_release_pro_jobs(v_pro.id, ''pro '' || v_to::text);', '    PERFORM public.tt_take_back(x.id, ''Pro suspended: '' || v_note) FROM (SELECT id FROM public.bookings WHERE pro_id = v_pro.id AND flow = 2 AND status IN (''on_the_way'', ''arrived'', ''in_progress'', ''awaiting_approval'')) x;
    PERFORM public.tt_release_pro_jobs(v_pro.id, ''pro '' || v_to::text);');

CREATE OR REPLACE FUNCTION public.reschedule_booking(p_booking_id uuid, p_date date, p_slot time, p_note text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_from public.booking_status; v_office boolean; v_cutoff integer; v_range tstzrange; v_prev uuid; u uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  -- On a booking of their own, staff have the same choices as any customer.
  v_office := public.has_permission('bookings.manage') AND b.customer_id <> auth.uid();
  IF b.id IS NULL OR NOT (v_office OR b.customer_id = auth.uid()) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status NOT IN ('open', 'assigned') OR (b.priority = 'emergency' AND b.preferred_end > now()) THEN
    RAISE EXCEPTION 'This job can no longer be rescheduled.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_office AND (SELECT count(*) FROM public.booking_status_history h WHERE h.booking_id = b.id AND h.event = 'rescheduled' AND h.actor_id = b.customer_id) >= 5 THEN
    RAISE EXCEPTION 'You have moved this job 5 times. Please contact support to change it again.' USING ERRCODE = 'P0001';
  END IF;
  -- Once the time has passed with nobody on the way, the customer is free to move it.
  IF NOT v_office AND b.status = 'assigned' AND b.preferred_end > now() THEN
    IF b.flow = 2 THEN RAISE EXCEPTION 'This visit is already approved. Contact support to change the time.' USING ERRCODE = 'P0001'; END IF;
    SELECT reschedule_cutoff_hours INTO v_cutoff FROM public.app_settings WHERE id;
    IF b.preferred_start - make_interval(hours => v_cutoff) < now() THEN
      RAISE EXCEPTION 'It is too close to the visit to reschedule online. Please contact support.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  v_range := public.tt_check_slot(p_date, p_slot, b.id, b.category_id, b.pincode, b.lat, b.lng, b.society_id, b.customer_id);
  v_from := b.status; v_prev := b.pro_id;
  -- A new time means our team approves it again: the old Pro may not be free.
  PERFORM public.tt_reopen_booking(b.id);
  -- A missed urgent visit becomes an ordinary one, at the ordinary charge unless it was already paid.
  UPDATE public.bookings SET preferred_start = lower(v_range), preferred_end = upper(v_range),
    visit_fee = CASE WHEN priority = 'emergency' AND visit_payment_status = 'not_due' THEN public.visit_charge(false) ELSE visit_fee END, priority = 'normal'
  WHERE id = b.id;
  IF b.priority = 'emergency' AND b.visit_payment_status IN ('not_due', 'due') THEN
    UPDATE public.booking_fee_splits s SET platform_paise = c.platform_paise, pro_paise = c.pro_paise, is_urgent = false FROM public.visit_fee_config c WHERE s.booking_id = b.id AND c.id;
  END IF;
  SELECT * INTO b FROM public.bookings WHERE id = b.id;
  IF v_prev IS NOT NULL THEN
    SELECT user_id INTO u FROM public.pros WHERE id = v_prev;
    PERFORM public.tt_notify(u, 'booking.rescheduled', b.reference || ': no longer yours', 'The time changed to ' || public.tt_fmt_when(lower(v_range)) || '. Our team will tell you if they give it to you again.',
      '/pro', 'bookings', b.id, 'resched:' || b.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  END IF;
  PERFORM public.tt_booking_history(b, v_from, 'rescheduled', 'New time: ' || public.tt_fmt_when(lower(v_range)) || coalesce('. ' || nullif(trim(p_note), ''), ''));
  IF v_office THEN
    PERFORM public.tt_notify_booking(b.id, 'booking.rescheduled', b.reference || ': rescheduled', 'New time: ' || public.tt_fmt_when(lower(v_range)) || '. We will confirm your Pro.', true, false, false);
  END IF;
  PERFORM public.tt_request_assignment(b.id, 'New time:');
  PERFORM public.tt_audit('booking.rescheduled', 'bookings', b.id, jsonb_build_object('start', lower(v_range), 'previous_pro_id', v_prev));
END $$;

DROP FUNCTION public.suggest_pros(uuid);
CREATE FUNCTION public.suggest_pros(p_booking_id uuid) RETURNS TABLE(pro_id uuid, full_name text, phone text, has_skill boolean, in_area boolean, distance_km numeric, on_duty boolean, on_leave boolean, busy boolean, active_jobs integer, rating_avg numeric, excluded boolean, cleared boolean, societies text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_min integer; v_at timestamptz;
BEGIN
  IF NOT public.has_permission('bookings.assign') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  SELECT estimated_duration_minutes INTO v_min FROM public.service_categories WHERE id = b.category_id;
  v_at := CASE WHEN b.priority = 'emergency' AND b.status = 'open' THEN now() ELSE b.preferred_start END;
  RETURN QUERY
  SELECT p.id, p.full_name, p.phone,
    EXISTS (SELECT 1 FROM public.pro_skills k WHERE k.pro_id = p.id AND k.category_id = b.category_id),
    public.tt_pro_in_area(p, b.pincode, b.lat, b.lng),
    public.tt_distance_km(b.lat, b.lng, p.base_lat, p.base_lng),
    p.availability = 'available',
    EXISTS (SELECT 1 FROM public.pro_leaves l WHERE l.pro_id = p.id AND (v_at AT TIME ZONE public.tt_tz())::date BETWEEN l.starts_on AND l.ends_on),
    NOT public.tt_pro_free(p.id, v_at, v_min, b.id),
    (SELECT count(*)::integer FROM public.bookings o WHERE o.pro_id = p.id AND o.status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval')),
    p.rating_avg,
    EXISTS (SELECT 1 FROM public.booking_pro_exclusions x WHERE x.booking_id = b.id AND x.pro_id = p.id),
    b.flow = 1 OR public.tt_pro_cleared(p.id, b.society_id),
    (SELECT string_agg(s.name, ', ' ORDER BY s.name) FROM public.society_pros m JOIN public.society s ON s.id = m.society_id WHERE m.pro_id = p.id AND m.status = 'approved')
  FROM public.pros p WHERE p.status = 'approved' AND p.user_id <> b.customer_id
  ORDER BY 13 DESC, 4 DESC, 5 DESC, 9 ASC, 8 ASC, 7 DESC, 6 ASC NULLS LAST, p.full_name
  LIMIT 100;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Visit charge, by UPI, before anyone sets off
-- ---------------------------------------------------------------------------
-- What the customer owes. Before the work is done that is the visit charge only.
CREATE OR REPLACE FUNCTION public.tt_computed_payable(p_booking_id uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH b AS (SELECT pricing_type, base_amount, status, flow, visit_fee, visit_payment_status FROM public.bookings WHERE id = p_booking_id),
       e AS (SELECT coalesce(sum(total_amount), 0) AS approved, count(*) AS n FROM public.booking_estimates WHERE booking_id = p_booking_id AND status = 'approved'),
       v AS (SELECT coalesce(sum(f.amount_paise), 0) / 100.0 AS fee FROM public.visit_fees f, b
             WHERE f.booking_id = p_booking_id AND (f.status = 'confirmed' OR (f.status = 'claimed' AND b.status <> 'cancelled')))
  SELECT round(CASE
      WHEN b.flow = 1 THEN v.fee
      WHEN b.visit_payment_status IN ('paid', 'refund_due') OR (b.visit_payment_status IN ('due', 'checking') AND b.status <> 'cancelled') THEN b.visit_fee
      ELSE 0 END
    + CASE
      WHEN b.status = 'cancelled' OR (b.flow = 2 AND b.status NOT IN ('work_completed', 'closed')) THEN 0
      WHEN b.pricing_type = 'free' THEN e.approved
      WHEN b.pricing_type IN ('fixed', 'inspection') THEN b.base_amount + e.approved
      WHEN e.n > 0 THEN e.approved
      ELSE b.base_amount
    END, 2) FROM b, e, v;
$$;

-- Runs after any money is recorded: is the visit charge covered now?
CREATE FUNCTION public.tt_visit_payment_refresh(p_booking_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_paid numeric;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF b.flow <> 2 OR b.visit_payment_status NOT IN ('due', 'checking') THEN RETURN; END IF;
  SELECT amount_paid INTO v_paid FROM public.payments WHERE booking_id = b.id;
  IF coalesce(v_paid, 0) < b.visit_fee THEN RETURN; END IF;
  UPDATE public.bookings SET visit_payment_status = CASE WHEN status = 'cancelled' THEN 'refund_due' ELSE 'paid' END, visit_paid_at = now() WHERE id = b.id RETURNING * INTO b;
  PERFORM public.tt_booking_history(b, b.status, 'visit_paid', 'Visit charge of ₹' || trim_scale(b.visit_fee) || ' confirmed.');
  IF b.visit_payment_status = 'refund_due' THEN
    PERFORM public.tt_alert_staff('payments.refund', 'visit_payment.refund_due', b.reference || ': refund the visit charge', 'The job was already cancelled when this payment was confirmed.', '/admin/jobs/' || b.id, 'bookings', b.id, 'visit_refund_due:' || b.id);
  ELSIF b.status = 'assigned' THEN
    PERFORM public.tt_notify_booking(b.id, 'visit_payment.confirmed', b.reference || ': you can set off', 'The visit charge is confirmed. Visit ' || public.tt_fmt_when(b.preferred_start) || '.', false, false, true);
  END IF;
END $$;

-- Everything the page needs to ask for the visit charge. Pros see the state only.
CREATE FUNCTION public.booking_visit_payment(p_booking_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('status', b.visit_payment_status, 'amount', b.visit_fee, 'urgent', b.priority = 'emergency', 'paid_at', b.visit_paid_at)
    || CASE WHEN b.customer_id = auth.uid() OR public.has_permission('payments.view') OR public.has_permission('visit_fees.manage') THEN
      jsonb_build_object('last', (SELECT jsonb_build_object('id', v.id, 'reference', v.reference, 'status', v.status, 'note', v.note, 'submitted_at', v.submitted_at, 'proof_path', v.proof_path) FROM public.visit_payments v WHERE v.booking_id = b.id ORDER BY v.submitted_at DESC LIMIT 1))
      || CASE WHEN b.customer_id = auth.uid() AND b.status = 'assigned' AND b.visit_payment_status = 'due'
        THEN (SELECT jsonb_build_object('upi_id', s.business_upi_id, 'payee', s.business_name) FROM public.app_settings s WHERE s.id) ELSE '{}'::jsonb END
      ELSE '{}'::jsonb END
  FROM public.bookings b WHERE b.id = p_booking_id AND b.flow = 2 AND b.visit_fee > 0 AND public.can_view_booking(b.id);
$$;

CREATE FUNCTION public.submit_visit_payment(p_booking_id uuid, p_reference text, p_proof_path text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'storage' AS $$
DECLARE b public.bookings%ROWTYPE; v_ref text := regexp_replace(coalesce(p_reference, ''), '\s', '', 'g'); v_id uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id AND customer_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.flow <> 2 OR b.status <> 'assigned' OR b.visit_payment_status <> 'due' THEN
    RAISE EXCEPTION '%', CASE b.visit_payment_status WHEN 'checking' THEN 'We are already checking your payment.' WHEN 'paid' THEN 'Your visit charge is already paid.' ELSE 'There is no visit charge to pay right now.' END USING ERRCODE = 'P0001';
  END IF;
  PERFORM public.tt_require_rating(b.id);
  IF v_ref !~ '^[0-9]{12}$' THEN RAISE EXCEPTION 'Enter the 12-digit UPI transaction number from your payment app.' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.visit_payments WHERE booking_id = b.id) >= 5 THEN RAISE EXCEPTION 'Too many tries. Please contact support.' USING ERRCODE = 'P0001'; END IF;
  IF p_proof_path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'payment-proofs' AND o.name = p_proof_path
      AND coalesce(o.owner_id, o.owner::text) = auth.uid()::text) THEN
    RAISE EXCEPTION 'The screenshot did not upload. Remove it and try again.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.visit_payments WHERE reference = v_ref AND status <> 'rejected')
     OR EXISTS (SELECT 1 FROM public.payment_transactions WHERE method = 'upi' AND reference = v_ref AND status = 'succeeded') THEN
    RAISE EXCEPTION 'This transaction number has already been used.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.visit_payments(booking_id, amount_paise, reference, proof_path, submitted_by) VALUES (b.id, round(b.visit_fee * 100), v_ref, p_proof_path, auth.uid()) RETURNING id INTO v_id;
  UPDATE public.bookings SET visit_payment_status = 'checking' WHERE id = b.id RETURNING * INTO b;
  PERFORM public.tt_booking_history(b, b.status, 'visit_payment_sent', 'UPI number received. We are checking it.');
  PERFORM public.tt_alert_staff('visit_fees.manage', 'visit_payment.submitted', CASE WHEN b.priority = 'emergency' THEN 'URGENT: ' ELSE '' END || 'Check a ₹' || trim_scale(b.visit_fee) || ' payment for ' || b.reference,
    'Look for UPI number ' || v_ref || ' in the business account.', '/admin/visit-charges', 'bookings', b.id, 'visit_payment:' || v_id);
  PERFORM public.tt_audit('visit_payment.submitted', 'visit_payments', v_id, jsonb_build_object('booking_id', b.id, 'reference', v_ref));
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'This transaction number has already been used.' USING ERRCODE = 'P0001';
END $$;

CREATE FUNCTION public.review_visit_payment(p_id uuid, p_received boolean, p_note text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v public.visit_payments%ROWTYPE; b public.bookings%ROWTYPE; p public.payments%ROWTYPE; v_tx uuid; v_no text; v_amt numeric; v_note text := nullif(trim(coalesce(p_note, '')), '');
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = (SELECT booking_id FROM public.visit_payments WHERE id = p_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0001'; END IF;
  IF b.customer_id = auth.uid() THEN RAISE EXCEPTION 'This is your own job. Ask another team member to do this.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO v FROM public.visit_payments WHERE id = p_id FOR UPDATE;
  IF v.status <> 'submitted' THEN RAISE EXCEPTION 'This payment has already been checked.' USING ERRCODE = 'P0001'; END IF;
  IF NOT coalesce(p_received, false) THEN
    IF length(coalesce(v_note, '')) < 3 THEN RAISE EXCEPTION 'Say what is wrong. The customer will see it.' USING ERRCODE = 'P0001'; END IF;
    UPDATE public.visit_payments SET status = 'rejected', decided_by = auth.uid(), decided_at = now(), note = v_note WHERE id = v.id;
    UPDATE public.bookings SET visit_payment_status = CASE WHEN status = 'assigned' THEN 'due' ELSE 'not_due' END WHERE id = b.id AND visit_payment_status = 'checking' RETURNING * INTO b;
    IF b.id IS NOT NULL THEN
      PERFORM public.tt_booking_history(b, b.status, 'visit_payment_rejected', v_note);
      PERFORM public.tt_notify_booking(b.id, 'visit_payment.rejected', b.reference || ': we could not find your payment', v_note || ' Check the number and send it again.', true, false, false);
    END IF;
    PERFORM public.tt_audit('visit_payment.rejected', 'visit_payments', v.id, jsonb_build_object('note', v_note));
    RETURN;
  END IF;
  IF b.visit_payment_status <> 'checking' THEN RAISE EXCEPTION 'The visit charge on this job is already settled. Reject this one and return the money.' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public.payment_transactions WHERE method = 'upi' AND reference = v.reference AND status = 'succeeded') THEN
    RAISE EXCEPTION 'A payment with this reference is already recorded.' USING ERRCODE = 'P0001';
  END IF;
  p := public.tt_sync_payment(b.id);
  v_amt := round(v.amount_paise / 100.0, 2);
  INSERT INTO public.payment_transactions(payment_id, amount, method, status, reference, paid_at, notes, recorded_by, recorded_by_pro)
  VALUES (p.id, v_amt, 'upi', 'succeeded', v.reference, v.submitted_at, 'Visit charge, checked by our team', auth.uid(), false) RETURNING id INTO v_tx;
  p.amount_payable := greatest(p.amount_payable, p.amount_paid + v_amt); p.amount_paid := p.amount_paid + v_amt; p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_paid = p.amount_paid, amount_payable = p.amount_payable, status = p.status WHERE id = p.id;
  v_no := public.tt_next_reference('receipt', 'RCT');
  INSERT INTO public.payment_receipts(payment_id, transaction_id, receipt_number) VALUES (p.id, v_tx, v_no);
  UPDATE public.visit_payments SET status = 'verified', decided_by = auth.uid(), decided_at = now(), note = v_note, transaction_id = v_tx WHERE id = v.id;
  PERFORM public.tt_visit_payment_refresh(b.id);
  PERFORM public.tt_notify_booking(b.id, 'payment.recorded', b.reference || ': payment confirmed', 'We received your ₹' || trim_scale(v_amt) || ' visit charge. Receipt ' || v_no || '.', true, false, false);
  PERFORM public.tt_audit('visit_payment.verified', 'visit_payments', v.id, jsonb_build_object('booking_id', b.id, 'transaction_id', v_tx, 'receipt', v_no));
END $$;

CREATE FUNCTION public.waive_visit_charge(p_booking_id uuid, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE;
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR b.flow <> 2 OR b.status <> 'assigned' OR b.visit_payment_status <> 'due' THEN RAISE EXCEPTION 'Only a visit charge that is still unpaid can be removed.' USING ERRCODE = 'P0001'; END IF;
  IF b.customer_id = auth.uid() THEN RAISE EXCEPTION 'This is your own job. Ask another team member to do this.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_note, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.bookings SET visit_payment_status = 'waived' WHERE id = b.id RETURNING * INTO b;
  IF EXISTS (SELECT 1 FROM public.payments WHERE booking_id = b.id) THEN PERFORM public.tt_sync_payment(b.id); END IF;
  PERFORM public.tt_booking_history(b, b.status, 'visit_waived', 'You don''t need to pay the visit charge.');
  PERFORM public.tt_booking_history(b, b.status, 'visit_waived_note', trim(p_note), false);
  PERFORM public.tt_notify_booking(b.id, 'visit_payment.waived', b.reference || ': no visit charge', 'The visit charge was removed for this job.', true, false, true);
  PERFORM public.tt_audit('visit_charge.waived', 'bookings', b.id, jsonb_build_object('note', trim(p_note)));
END $$;

-- After a cancelled job: keep the visit charge instead of refunding it.
CREATE FUNCTION public.keep_visit_charge(p_booking_id uuid, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE;
BEGIN
  IF NOT public.has_permission('payments.refund') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(p_note, ''))) < 5 THEN RAISE EXCEPTION 'Give a reason. The customer will see it.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_not_own(p_booking_id);
  UPDATE public.bookings SET visit_payment_status = 'paid' WHERE id = p_booking_id AND visit_payment_status = 'refund_due' RETURNING * INTO b;
  IF b.id IS NULL THEN RAISE EXCEPTION 'No refund is waiting on this job.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_booking_history(b, b.status, 'visit_charge_kept', trim(p_note));
  PERFORM public.tt_notify_booking(b.id, 'visit_payment.kept', b.reference || ': visit charge not refunded', trim(p_note), true, false, false);
  PERFORM public.tt_audit('visit_charge.kept', 'bookings', b.id, jsonb_build_object('note', trim(p_note)));
END $$;

-- Nobody sets off before the visit charge is in, however the status is changed.
CREATE FUNCTION public.tt_require_visit_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_why text;
BEGIN
  IF NEW.visit_fee > 0 AND NEW.visit_payment_status NOT IN ('paid', 'waived') THEN
    RAISE EXCEPTION 'Wait for the visit charge to be confirmed before setting off.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public.tt_require_rating(NEW.id);
  -- The approval can have ended since the job was given out. A check that is
  -- only new or being repeated doesn't stop a visit that was already promised.
  v_why := public.tt_visit_concern(NEW.pro_id, NEW.society_id);
  IF v_why = 'a safety check is open or failed' THEN
    RAISE EXCEPTION 'This Pro has a safety check to pass before they can start this visit.' USING ERRCODE = 'P0001';
  ELSIF v_why IS NOT NULL THEN
    RAISE EXCEPTION 'This Pro is not approved any more, so they can''t start this visit. Another Pro has to be chosen.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.tt_pro_cleared(NEW.pro_id, NEW.society_id) THEN
    PERFORM public.tt_audit('verification.promised_visit_allowed', 'bookings', NEW.id, jsonb_build_object('pro_id', NEW.pro_id));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_booking_visit_prepaid BEFORE UPDATE OF status ON public.bookings FOR EACH ROW
  WHEN (NEW.flow = 2 AND OLD.status = 'assigned' AND NEW.status NOT IN ('assigned', 'open', 'cancelled')) EXECUTE FUNCTION public.tt_require_visit_payment();

CREATE FUNCTION public.tt_visit_refunded() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_TABLE_NAME = 'visit_fees' THEN
    UPDATE public.bookings SET visit_payment_status = 'refunded' WHERE id = NEW.booking_id AND flow = 2 AND visit_payment_status IN ('paid', 'refund_due');
  ELSE
    UPDATE public.bookings b SET visit_payment_status = 'refunded' FROM public.payments p
    WHERE p.id = NEW.payment_id AND b.id = p.booking_id AND b.visit_payment_status = 'refund_due'
      AND (SELECT sum(r.amount) FROM public.refunds r WHERE r.payment_id = p.id) >= b.visit_fee;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_visit_refunded AFTER INSERT ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.tt_visit_refunded();
CREATE TRIGGER trg_visit_refunded AFTER UPDATE OF status ON public.visit_fees FOR EACH ROW WHEN (NEW.status = 'refunded') EXECUTE FUNCTION public.tt_visit_refunded();

SELECT public.tt_patch('public.record_payment',
  '  p := public.tt_sync_payment(b.id);
  IF p_amount IS NULL',
  '  -- The visit charge comes to us digitally, never in cash.
  IF b.flow = 2 AND b.visit_payment_status IN (''due'', ''checking'') THEN
    IF NOT v_staff OR p_method NOT IN (''upi'', ''bank_transfer'') THEN RAISE EXCEPTION ''The visit charge can only be paid by UPI.'' USING ERRCODE = ''P0001''; END IF;
    IF p_amount IS DISTINCT FROM b.visit_fee THEN RAISE EXCEPTION ''Only the visit charge of ₹% is due now.'', trim_scale(b.visit_fee) USING ERRCODE = ''P0001''; END IF;
  END IF;
  p := public.tt_sync_payment(b.id);
  IF p_amount IS NULL',
  '  v_no := public.tt_next_reference(''receipt'', ''RCT'');', '  PERFORM public.tt_visit_payment_refresh(b.id);
  v_no := public.tt_next_reference(''receipt'', ''RCT'');');
-- Money can arrive after the Pro gave the job back or the job was cancelled.
-- It is still this booking's visit charge: kept for the next Pro, or refunded.
SELECT public.tt_patch('public.tt_gateway_capture',
  '  p := public.tt_sync_payment(b.id);
  v_surplus := greatest(0, round((p.amount_paid + v_amt - p.amount_payable) * 100));',
  '  UPDATE public.bookings SET visit_payment_status = ''due'' WHERE id = b.id AND flow = 2 AND visit_payment_status = ''not_due'' AND visit_fee > 0 AND visit_fee <= v_amt
    AND status IN (''open'', ''assigned'', ''cancelled'');
  SELECT * INTO b FROM public.bookings WHERE id = b.id;
  p := public.tt_sync_payment(b.id);
  v_surplus := greatest(0, round((p.amount_paid + v_amt - p.amount_payable - CASE WHEN b.flow = 2 AND b.status = ''cancelled'' AND b.visit_payment_status = ''due'' THEN b.visit_fee ELSE 0 END) * 100));',
  '  v_no := public.tt_next_reference(''receipt'', ''RCT'');', '  PERFORM public.tt_visit_payment_refresh(b.id);
  v_no := public.tt_next_reference(''receipt'', ''RCT'');');
SELECT public.tt_patch('public.tt_gateway_prepare_order', '  p := public.tt_sync_payment(b.id);', '  IF b.status = ''assigned'' THEN PERFORM public.tt_require_rating(b.id); END IF;
  p := public.tt_sync_payment(b.id);');
SELECT public.tt_patch('public.tt_gateway_prepare_order',
  'IF b.status NOT IN (''work_completed'', ''closed'', ''cancelled'') THEN', 'IF b.status NOT IN (''work_completed'', ''closed'', ''cancelled'') AND NOT (b.flow = 2 AND b.status = ''assigned'' AND b.visit_payment_status = ''due'') THEN');
-- A payment that turns out to be wrong stops the visit again.
SELECT public.tt_patch('public.void_payment',
  '  PERFORM public.tt_audit(''payment.voided''', '  UPDATE public.bookings SET visit_payment_status = CASE WHEN status = ''assigned'' THEN ''due'' ELSE ''not_due'' END, visit_paid_at = NULL
  WHERE id = p.booking_id AND flow = 2 AND status IN (''open'', ''assigned'') AND visit_payment_status = ''paid'' AND p.amount_paid < visit_fee;
  PERFORM public.tt_audit(''payment.voided''');

-- ---------------------------------------------------------------------------
-- 6. Status changes
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.tt_has_completion_photo(p_booking_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.booking_attachments a WHERE a.booking_id = p_booking_id AND a.kind = 'after'
    AND a.created_at > coalesce((SELECT max(h.created_at) FROM public.booking_status_history h WHERE h.booking_id = p_booking_id AND h.event IN ('reopened', 'released')), '-infinity'));
$$;

CREATE OR REPLACE FUNCTION public.transition_booking(p_booking_id uuid, p_to public.booking_status, p_note text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  b public.bookings%ROWTYPE; v_from public.booking_status; v_office boolean;
  v_pro boolean; v_cust boolean; v_ok boolean; v_cutoff integer; v_note text := trim(coalesce(p_note, ''));
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_view_booking(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_from := b.status;
  v_pro := public.is_booking_pro(b.id);
  v_cust := b.customer_id = auth.uid();
  -- On a booking of their own, staff have the same choices as any customer.
  v_office := public.has_permission('bookings.manage') AND NOT v_cust;
  IF v_from = p_to THEN RETURN; END IF;
  IF b.flow = 2 THEN
    -- Said plainly, because these are the moments people get stuck on.
    IF p_to = 'arrived' AND v_from IN ('assigned', 'on_the_way') AND (v_pro OR v_office) THEN
      RAISE EXCEPTION 'Enter the customer''s arrival code to confirm you are there.' USING ERRCODE = 'P0001';
    ELSIF p_to = 'closed' AND v_from = 'work_completed' AND NOT v_office AND (v_pro OR v_cust) THEN
      RAISE EXCEPTION 'The job is completed when your Pro enters the completion code.' USING ERRCODE = 'P0001';
    ELSIF p_to = 'closed' AND v_from = 'work_completed' AND length(v_note) < 5 THEN
      RAISE EXCEPTION 'Say how you checked with the customer that the work is done.' USING ERRCODE = 'P0001';
    ELSIF p_to = 'cancelled' AND v_cust AND NOT v_office AND v_from NOT IN ('open', 'cancelled', 'closed') THEN
      RAISE EXCEPTION 'This booking is already approved, so it can''t be cancelled here. Send a cancellation request and our team will look at it.' USING ERRCODE = 'P0001';
    ELSIF p_to = 'work_completed' AND v_from = 'in_progress' AND (v_pro OR v_office) AND NOT public.tt_has_completion_photo(b.id) THEN
      RAISE EXCEPTION 'Add a photo of the finished work first.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  v_ok := CASE
    WHEN v_from = 'assigned' AND p_to IN ('on_the_way', 'arrived') THEN v_pro OR v_office
    WHEN v_from = 'on_the_way' AND p_to = 'arrived' THEN v_pro OR v_office
    WHEN v_from = 'arrived' AND p_to = 'in_progress' THEN v_pro OR v_office
    WHEN v_from = 'in_progress' AND p_to = 'work_completed' THEN v_pro OR v_office
    WHEN v_from = 'work_completed' AND p_to IN ('closed', 'in_progress') THEN v_cust OR v_office
    WHEN p_to = 'cancelled' AND v_from IN ('open', 'assigned') THEN v_cust OR v_office
    WHEN p_to = 'cancelled' AND v_from IN ('on_the_way', 'arrived', 'in_progress', 'awaiting_approval') THEN v_office
    ELSE false
  END;
  IF NOT v_ok THEN
    IF v_office OR v_pro OR v_cust THEN
      RAISE EXCEPTION 'A job that is "%" cannot move to "%".', public.tt_status_label(v_from), public.tt_status_label(p_to) USING ERRCODE = 'P0001';
    END IF;
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF v_from = 'work_completed' AND p_to = 'in_progress' AND length(v_note) < 3 THEN RAISE EXCEPTION 'Say what still needs to be done.' USING ERRCODE = 'P0001'; END IF;
  IF p_to = 'cancelled' THEN
    IF length(v_note) < 3 THEN RAISE EXCEPTION 'Please give a reason for cancelling.' USING ERRCODE = 'P0001'; END IF;
    IF NOT v_office AND v_from = 'assigned' AND b.priority <> 'emergency' AND b.preferred_end > now() THEN
      SELECT cancel_cutoff_hours INTO v_cutoff FROM public.app_settings WHERE id;
      IF b.preferred_start - make_interval(hours => v_cutoff) < now() THEN
        RAISE EXCEPTION 'It is too close to the visit to cancel online. Please contact support.' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now(), cancel_reason = v_note, offered_pro_id = NULL, offer_expires_at = NULL,
      -- A visit that never happened is refunded unless our team decides otherwise.
      visit_payment_status = CASE WHEN flow = 1 THEN visit_payment_status WHEN visit_payment_status = 'due' THEN 'not_due'
        WHEN visit_payment_status = 'paid' AND v_from IN ('open', 'assigned', 'on_the_way') THEN 'refund_due' ELSE visit_payment_status END
    WHERE id = b.id RETURNING * INTO b;
    UPDATE public.cancellation_requests SET status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = 'Job cancelled', refund_visit = b.visit_payment_status = 'refund_due'
    WHERE booking_id = b.id AND status = 'pending';
    IF b.visit_payment_status = 'refund_due' THEN
      PERFORM public.tt_alert_staff('payments.refund', 'visit_payment.refund_due', b.reference || ': refund the visit charge', 'The job was cancelled before the visit.', '/admin/jobs/' || b.id, 'bookings', b.id, 'visit_refund_due:' || b.id);
    END IF;
  ELSIF p_to = 'work_completed' THEN
    UPDATE public.bookings SET status = p_to, completed_at = now(), completion_alerted_at = NULL WHERE id = b.id RETURNING * INTO b;
  ELSIF p_to = 'closed' THEN
    UPDATE public.bookings SET status = p_to, closed_at = now() WHERE id = b.id RETURNING * INTO b;
  ELSE
    UPDATE public.bookings SET status = p_to WHERE id = b.id RETURNING * INTO b;
  END IF;
  PERFORM public.tt_booking_history(b, v_from,
    CASE WHEN v_from = 'work_completed' AND p_to = 'in_progress' THEN 'reopened' WHEN p_to = 'closed' AND b.flow = 2 THEN 'closed_by_office' ELSE 'status_change' END, p_note);
  -- The completion code has its own message.
  PERFORM public.tt_notify_booking(b.id, 'booking.' || p_to::text, b.reference || ': ' || public.tt_status_label(p_to),
    coalesce(nullif(v_note, ''), CASE WHEN p_to = 'on_the_way' AND b.flow = 2 THEN 'Share your arrival code only when they are at your door.' ELSE 'Open the booking for details.' END),
    NOT (b.flow = 2 AND p_to = 'work_completed'), v_cust OR p_to IN ('cancelled', 'closed'), p_to IN ('cancelled', 'closed', 'in_progress'));
  PERFORM public.tt_audit('booking.status_changed', 'bookings', b.id, jsonb_build_object('from', v_from, 'to', p_to, 'note', p_note));
END $$;

CREATE FUNCTION public.request_cancellation(p_booking_id uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_id uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id AND customer_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status = 'open' THEN RAISE EXCEPTION 'You can still cancel this yourself.' USING ERRCODE = 'P0001'; END IF;
  IF b.status NOT IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval') THEN RAISE EXCEPTION 'This job can no longer be cancelled.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'Tell us why (5 to 500 characters).' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public.cancellation_requests WHERE booking_id = b.id AND status = 'pending') THEN RAISE EXCEPTION 'We already have your request.' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.cancellation_requests WHERE booking_id = b.id) >= 3 THEN RAISE EXCEPTION 'Please contact support about this booking.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.cancellation_requests(booking_id, reason, requested_by) VALUES (b.id, trim(p_reason), auth.uid()) RETURNING id INTO v_id;
  PERFORM public.tt_booking_history(b, b.status, 'cancellation_requested', trim(p_reason));
  PERFORM public.tt_alert_staff('bookings.manage', 'cancellation.requested', b.reference || ': customer wants to cancel', trim(p_reason), '/admin/jobs/' || b.id, 'bookings', b.id, 'cancel_request:' || v_id);
  PERFORM public.tt_audit('cancellation.requested', 'cancellation_requests', v_id, jsonb_build_object('booking_id', b.id, 'reason', trim(p_reason), 'status', b.status));
END $$;

CREATE FUNCTION public.decide_cancellation(p_id uuid, p_approve boolean, p_note text, p_refund boolean DEFAULT true) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; r public.cancellation_requests%ROWTYPE; v_note text := trim(coalesce(p_note, '')); v_paid boolean;
BEGIN
  IF NOT public.has_permission('bookings.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = (SELECT booking_id FROM public.cancellation_requests WHERE id = p_id) FOR UPDATE;
  SELECT * INTO r FROM public.cancellation_requests WHERE id = p_id FOR UPDATE;
  IF r.id IS NULL OR r.status <> 'pending' THEN RAISE EXCEPTION 'This request has already been decided.' USING ERRCODE = 'P0001'; END IF;
  IF b.customer_id = auth.uid() THEN RAISE EXCEPTION 'This is your own job. Ask another team member to do this.' USING ERRCODE = 'P0001'; END IF;
  IF length(v_note) < 5 THEN RAISE EXCEPTION 'Explain the decision. The customer will see it.' USING ERRCODE = 'P0001'; END IF;
  v_paid := b.visit_payment_status IN ('paid', 'checking');
  UPDATE public.cancellation_requests SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, refund_visit = CASE WHEN p_approve AND v_paid THEN coalesce(p_refund, true) END,
    decision_note = v_note, decided_by = auth.uid(), decided_at = now() WHERE id = r.id;
  IF p_approve THEN
    PERFORM public.transition_booking(b.id, 'cancelled', v_note);
    -- Refunding or keeping the visit charge is part of the decision.
    UPDATE public.bookings SET visit_payment_status = CASE WHEN coalesce(p_refund, true) THEN 'refund_due' ELSE 'paid' END WHERE id = b.id AND visit_payment_status IN ('paid', 'refund_due');
    IF coalesce(p_refund, true) AND b.visit_payment_status = 'paid' THEN
      PERFORM public.tt_alert_staff('payments.refund', 'visit_payment.refund_due', b.reference || ': refund the visit charge', v_note, '/admin/jobs/' || b.id, 'bookings', b.id, 'visit_refund_due:' || b.id);
    END IF;
  ELSE
    PERFORM public.tt_booking_history(b, b.status, 'cancellation_rejected', v_note);
    PERFORM public.tt_notify_booking(b.id, 'cancellation.rejected', b.reference || ': the visit is still on', v_note, true, false, false);
  END IF;
  PERFORM public.tt_audit('cancellation.' || CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, 'cancellation_requests', r.id,
    jsonb_build_object('booking_id', b.id, 'visit_fee', b.visit_fee, 'visit_payment', b.visit_payment_status, 'refund', p_approve AND v_paid AND coalesce(p_refund, true), 'note', v_note));
END $$;

-- ---------------------------------------------------------------------------
-- 7. Arrival code
-- ---------------------------------------------------------------------------
-- For the customer only. A Pro has no way to read it.
CREATE OR REPLACE FUNCTION public.my_arrival_code(p_booking_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_code text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.bookings WHERE id = p_booking_id AND customer_id = auth.uid()
      AND ((flow = 1 AND visit_fee > 0 AND status IN ('assigned', 'on_the_way', 'arrived')) OR (flow = 2 AND status IN ('assigned', 'on_the_way')))) THEN RETURN NULL; END IF;
  INSERT INTO public.booking_arrival_codes(booking_id, code)
  VALUES (p_booking_id, lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 10000)::text, 4, '0'))
  ON CONFLICT (booking_id) DO NOTHING;
  SELECT code INTO v_code FROM public.booking_arrival_codes WHERE booking_id = p_booking_id;
  RETURN v_code;
END $$;

-- Wrong codes: 5 in 15 minutes means a pause, 10 in all means our team has to help.
CREATE FUNCTION public.tt_code_locked(p_booking_id uuid, p_kind text, p_since timestamptz) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN count(*) >= 10 THEN 'Too many wrong codes. Our team has been told and will help you.'
    WHEN count(*) FILTER (WHERE created_at > now() - interval '15 minutes') >= 5 THEN 'Too many wrong codes. Wait 15 minutes and check the code with the customer.' END
  FROM public.booking_code_attempts WHERE booking_id = p_booking_id AND kind = p_kind AND NOT ok AND created_at >= p_since;
$$;

CREATE OR REPLACE FUNCTION public.confirm_arrival_code(p_booking_id uuid, p_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; c public.booking_arrival_codes%ROWTYPE; v_msg text; v_ok boolean;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_booking_pro(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.flow = 2 THEN
    IF b.status = 'assigned' THEN RAISE EXCEPTION 'Tap "I''m on my way" first.' USING ERRCODE = 'P0001'; END IF;
    IF b.status <> 'on_the_way' THEN RETURN jsonb_build_object('ok', false, 'message', 'Your arrival is already confirmed.'); END IF;
  ELSE
    IF b.status NOT IN ('arrived', 'in_progress', 'awaiting_approval', 'work_completed') THEN RAISE EXCEPTION 'Mark your arrival first.' USING ERRCODE = 'P0001'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.visit_fees WHERE booking_id = b.id AND status = 'claimed') THEN RETURN jsonb_build_object('ok', false, 'message', 'This visit does not need a code.'); END IF;
  END IF;
  SELECT * INTO c FROM public.booking_arrival_codes WHERE booking_id = b.id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'message', 'Ask the customer to open this job on their phone; the code is shown there.'); END IF;
  v_msg := CASE WHEN b.flow = 2 THEN public.tt_code_locked(b.id, 'arrival', c.created_at) WHEN c.attempts >= 5 THEN 'Too many wrong codes. Ask the customer to confirm in their app.' END;
  IF v_msg IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'message', v_msg, 'locked', true); END IF;
  v_ok := c.code = trim(coalesce(p_code, ''));
  INSERT INTO public.booking_code_attempts(booking_id, kind, ok, actor_id) VALUES (b.id, 'arrival', v_ok, auth.uid());
  IF NOT v_ok THEN
    UPDATE public.booking_arrival_codes SET attempts = attempts + 1 WHERE booking_id = b.id RETURNING * INTO c;
    PERFORM public.tt_audit('arrival_code.wrong', 'bookings', b.id, jsonb_build_object('attempts', c.attempts));
    IF c.attempts IN (5, 10) THEN
      PERFORM public.tt_alert_staff('bookings.manage', 'arrival_code.locked', b.reference || ': ' || c.attempts || ' wrong arrival codes', 'Call the customer and the Pro.', '/admin/jobs/' || b.id, 'bookings', b.id, 'arrival_locked:' || b.id || ':' || c.attempts || ':' || extract(epoch FROM c.created_at)::bigint);
    END IF;
    RETURN jsonb_build_object('ok', false, 'message', 'That code is not right. Ask the customer to read it again.');
  END IF;
  IF b.flow = 2 THEN PERFORM public.tt_confirm_arrival(b.id, 'Arrival confirmed with the customer''s code.');
  ELSE PERFORM public.tt_visit_fee_confirm(b.id, 'code', auth.uid()); END IF;
  RETURN jsonb_build_object('ok', true, 'message', 'Arrival confirmed.');
END $$;

CREATE FUNCTION public.tt_confirm_arrival(p_booking_id uuid, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE;
BEGIN
  UPDATE public.bookings SET status = 'arrived' WHERE id = p_booking_id AND status = 'on_the_way' RETURNING * INTO b;
  IF b.id IS NULL THEN RAISE EXCEPTION 'The Pro has to be on the way first.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_booking_history(b, 'on_the_way', 'arrival_confirmed', p_note);
  PERFORM public.tt_notify_booking(b.id, 'booking.arrived', b.reference || ': your Pro has arrived', 'They will look at the problem first. Any extra work needs your approval.', true, false, false);
  PERFORM public.tt_audit('booking.arrival_confirmed', 'bookings', b.id, jsonb_build_object('note', p_note));
END $$;

-- When the code can't be used, our team can confirm after speaking to the customer.
CREATE FUNCTION public.office_confirm_arrival(p_booking_id uuid, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.has_permission('bookings.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(p_note, ''))) < 5 THEN RAISE EXCEPTION 'Say how the customer confirmed it.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_not_own(p_booking_id);
  PERFORM 1 FROM public.bookings WHERE id = p_booking_id AND flow = 2 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_confirm_arrival(p_booking_id, 'Arrival confirmed by our team.');
  PERFORM public.tt_audit('booking.arrival_by_office', 'bookings', p_booking_id, jsonb_build_object('note', trim(p_note)));
END $$;

SELECT public.tt_patch('public.mark_arrived',
  '  IF b.status NOT IN (''assigned'', ''on_the_way'')', '  IF b.flow = 2 THEN RAISE EXCEPTION ''Enter the customer''''s arrival code to confirm you are there.'' USING ERRCODE = ''P0001''; END IF;
  IF b.status NOT IN (''assigned'', ''on_the_way'')');

-- The visit is earned on arrival. For new jobs the split was fixed at booking,
-- and the money is already with us.
CREATE OR REPLACE FUNCTION public.tt_visit_fee_on_status() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.visit_fee_config%ROWTYPE; s public.booking_fee_splits%ROWTYPE; v_paise integer := round(NEW.visit_fee * 100); v_plat integer; v_id uuid;
BEGIN
  IF NEW.status = 'arrived' AND OLD.status IN ('assigned', 'on_the_way') AND v_paise > 0 AND NEW.pro_id IS NOT NULL AND (NEW.flow = 1 OR NEW.visit_payment_status = 'paid') THEN
    SELECT * INTO c FROM public.visit_fee_config WHERE id;
    SELECT * INTO s FROM public.booking_fee_splits WHERE booking_id = NEW.id;
    -- The price was fixed when the customer booked. If the configured amount
    -- has changed since, keep the same proportions; the parts still add up.
    v_plat := CASE WHEN s.platform_paise + s.pro_paise = v_paise THEN s.platform_paise
                   WHEN c.amount_paise = v_paise THEN c.platform_paise
                   WHEN c.amount_paise > 0 THEN round(v_paise::numeric * c.platform_paise / c.amount_paise)
                   ELSE v_paise END;
    INSERT INTO public.visit_fees(booking_id, pro_id, amount_paise, platform_paise, pro_paise, arrival_marked_by)
    VALUES (NEW.id, NEW.pro_id, v_paise, v_plat, v_paise - v_plat, auth.uid())
    ON CONFLICT (booking_id) WHERE status NOT IN ('waived', 'refunded') DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN
      PERFORM public.tt_audit('visit_fee.claimed', 'visit_fees', v_id, jsonb_build_object('booking_id', NEW.id, 'pro_id', NEW.pro_id));
      IF NEW.flow = 2 THEN PERFORM public.tt_visit_fee_confirm(NEW.id, CASE WHEN public.is_booking_pro(NEW.id) THEN 'code' ELSE 'staff' END, auth.uid()); END IF;
    END IF;
    IF v_id IS NULL AND NEW.flow = 2 THEN
      -- Another Pro was here before on this same charge. The customer pays
      -- nothing more; whether we pay this Pro as well is decided separately.
      INSERT INTO public.extra_visit_shares(booking_id, pro_id, first_pro_id, amount_paise)
      SELECT NEW.id, NEW.pro_id, f.pro_id, v_paise - v_plat FROM public.visit_fees f
      WHERE f.booking_id = NEW.id AND f.status NOT IN ('waived', 'refunded') AND f.pro_id <> NEW.pro_id AND v_paise > v_plat
      ON CONFLICT DO NOTHING RETURNING id INTO v_id;
      IF v_id IS NOT NULL THEN
        PERFORM public.tt_alert_staff('visit_fees.manage', 'visit_share.extra', NEW.reference || ': decide the second Pro''s share', 'Two Pros have come for this booking. The first keeps their share. Decide whether to pay the second one too.', '/admin/payouts', 'bookings', NEW.id, 'visit_share.extra:' || v_id);
        PERFORM public.tt_audit('visit_share.extra', 'extra_visit_shares', v_id, jsonb_build_object('booking_id', NEW.id, 'pro_id', NEW.pro_id));
      END IF;
    END IF;
  ELSIF auth.uid() = NEW.customer_id AND (NEW.status = 'closed' OR (OLD.status = 'awaiting_approval' AND NEW.status = 'in_progress')) THEN
    -- The customer answered the Pro's estimate or closed the finished job.
    PERFORM public.tt_visit_fee_confirm(NEW.id, 'implied', auth.uid());
  END IF;
  IF NEW.status = 'cancelled' THEN PERFORM public.tt_visit_fee_sync(NEW.id); END IF;
  RETURN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- 8. Completion code and photos
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.tt_issue_completion_code(p_booking_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; c public.booking_completion_codes%ROWTYPE; v_code text; v_salt uuid := gen_random_uuid(); v_note uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  SELECT * INTO c FROM public.booking_completion_codes WHERE booking_id = b.id FOR UPDATE;
  v_code := lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000)::text, 6, '0');
  -- An old code must not be left lying in a message.
  UPDATE public.notifications SET body = 'This code has been replaced or used.' WHERE id = c.notification_id;
  -- Written straight in: the customer may be the one asking for a new code.
  INSERT INTO public.notifications(user_id, event, title, body, link, entity, entity_id, dedupe_key)
  VALUES (b.customer_id, 'completion.code', b.reference || ': your completion code is ' || v_code,
    'Is the work done? Then read this code to your Pro. Don''t share it before that. It works for 30 minutes.',
    '/app/jobs/' || b.id, 'bookings', b.id, 'completion.code:' || b.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS')) RETURNING id INTO v_note;
  INSERT INTO public.booking_completion_codes AS x (booking_id, salt, code_hash, notification_id, expires_at)
  VALUES (b.id, v_salt, encode(sha256(convert_to(v_code || v_salt::text, 'UTF8')), 'hex'), v_note, now() + interval '30 minutes')
  ON CONFLICT (booking_id) DO UPDATE SET salt = EXCLUDED.salt, code_hash = EXCLUDED.code_hash, notification_id = EXCLUDED.notification_id, attempts = 0,
    sends = x.sends + 1, sent_at = now(), expires_at = EXCLUDED.expires_at, verified_at = NULL;
  PERFORM public.tt_audit('completion_code.sent', 'bookings', b.id, '{}');
END $$;

CREATE FUNCTION public.tt_completion_code_on_status() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.status = 'work_completed' THEN PERFORM public.tt_issue_completion_code(NEW.id);
  ELSE
    UPDATE public.notifications SET title = NEW.reference || ': completion code', body = 'This code has been replaced or used.' WHERE id = (SELECT notification_id FROM public.booking_completion_codes WHERE booking_id = NEW.id);
    IF NEW.status = 'in_progress' THEN DELETE FROM public.booking_completion_codes WHERE booking_id = NEW.id; END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_booking_completion_code AFTER UPDATE OF status ON public.bookings FOR EACH ROW
  WHEN (NEW.flow = 2 AND ((NEW.status = 'work_completed' AND OLD.status = 'in_progress') OR (OLD.status = 'work_completed' AND NEW.status <> 'work_completed'))) EXECUTE FUNCTION public.tt_completion_code_on_status();

-- What the customer's page shows. The code comes from their own message.
CREATE FUNCTION public.my_completion_code(p_booking_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('code', CASE WHEN c.expires_at > now() AND c.attempts < 5 THEN right(n.title, 6) END, 'expires_at', c.expires_at, 'sent_at', c.sent_at)
  FROM public.booking_completion_codes c JOIN public.bookings b ON b.id = c.booking_id AND b.customer_id = auth.uid() AND b.status = 'work_completed'
  LEFT JOIN public.notifications n ON n.id = c.notification_id AND n.user_id = auth.uid() WHERE c.booking_id = p_booking_id;
$$;

CREATE FUNCTION public.resend_completion_code(p_booking_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; c public.booking_completion_codes%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT (b.customer_id = auth.uid() OR public.is_booking_pro(b.id) OR public.has_permission('bookings.manage')) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.flow <> 2 OR b.status <> 'work_completed' THEN RAISE EXCEPTION 'No completion code is needed right now.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO c FROM public.booking_completion_codes WHERE booking_id = b.id FOR UPDATE;
  IF c.sent_at > now() - interval '1 minute' THEN RAISE EXCEPTION 'A code was sent a moment ago. Wait a minute before asking for another.' USING ERRCODE = 'P0001'; END IF;
  IF c.sends >= 8 THEN RAISE EXCEPTION 'Too many codes were sent. Our team will help: please contact support.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_issue_completion_code(b.id);
END $$;

CREATE FUNCTION public.confirm_completion(p_booking_id uuid, p_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; c public.booking_completion_codes%ROWTYPE; v_ok boolean; v_msg text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_booking_pro(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.flow <> 2 OR b.status <> 'work_completed' THEN RAISE EXCEPTION 'Mark the work as done first.' USING ERRCODE = 'P0001'; END IF;
  IF NOT public.tt_has_completion_photo(b.id) THEN RAISE EXCEPTION 'Add a photo of the finished work first.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO c FROM public.booking_completion_codes WHERE booking_id = b.id FOR UPDATE;
  IF c.booking_id IS NULL OR c.expires_at <= now() THEN RETURN jsonb_build_object('ok', false, 'message', 'This code has expired. Send the customer a new one.', 'expired', true); END IF;
  IF c.attempts >= 5 THEN RETURN jsonb_build_object('ok', false, 'message', 'Too many wrong codes. Send the customer a new one.', 'expired', true); END IF;
  v_msg := public.tt_code_locked(b.id, 'completion', b.completed_at);
  IF v_msg LIKE '%our team%' OR v_msg LIKE '%Our team%' THEN RETURN jsonb_build_object('ok', false, 'message', v_msg, 'locked', true); END IF;
  v_ok := c.code_hash = encode(sha256(convert_to(trim(coalesce(p_code, '')) || c.salt::text, 'UTF8')), 'hex');
  INSERT INTO public.booking_code_attempts(booking_id, kind, ok, actor_id) VALUES (b.id, 'completion', v_ok, auth.uid());
  IF NOT v_ok THEN
    UPDATE public.booking_completion_codes SET attempts = attempts + 1 WHERE booking_id = b.id;
    PERFORM public.tt_audit('completion_code.wrong', 'bookings', b.id, jsonb_build_object('attempts', c.attempts + 1));
    IF public.tt_code_locked(b.id, 'completion', b.completed_at) LIKE '%Our team%' THEN
      PERFORM public.tt_alert_staff('bookings.manage', 'completion_code.locked', b.reference || ': too many wrong completion codes', 'Call the customer and check whether the work is done.', '/admin/jobs/' || b.id, 'bookings', b.id, 'completion_locked:' || b.id || ':' || extract(epoch FROM b.completed_at)::bigint);
    END IF;
    RETURN jsonb_build_object('ok', false, 'message', 'That code is not right. Ask the customer to read it again.');
  END IF;
  UPDATE public.booking_completion_codes SET verified_at = now() WHERE booking_id = b.id;
  UPDATE public.bookings SET status = 'closed', closed_at = now() WHERE id = b.id RETURNING * INTO b;
  PERFORM public.tt_booking_history(b, 'work_completed', 'completion_verified', 'You confirmed the work with your completion code.');
  PERFORM public.tt_notify_booking(b.id, 'booking.closed', b.reference || ': completed', 'Please rate your visit. It takes a few seconds.', true, false, false);
  PERFORM public.tt_audit('booking.completed', 'bookings', b.id, jsonb_build_object('from', 'work_completed', 'to', 'closed', 'by', 'completion code'));
  RETURN jsonb_build_object('ok', true, 'message', 'Job completed.');
END $$;

SELECT public.tt_patch('public.add_booking_attachments',
  '  IF b.status IN (''closed'', ''cancelled'') THEN', '  -- Photos of the finished work are the Pro''s evidence.
  IF p_kind IN (''before'', ''after'') AND NOT (public.is_booking_pro(b.id) OR (public.has_permission(''bookings.manage'') AND b.customer_id <> auth.uid())) THEN
    RAISE EXCEPTION ''Only the Pro can add photos of the work.'' USING ERRCODE = ''P0001'';
  END IF;
  IF p_kind = ''after'' AND b.flow = 2 AND b.status NOT IN (''in_progress'', ''work_completed'') THEN
    RAISE EXCEPTION ''Add photos of the finished work once the work has started.'' USING ERRCODE = ''P0001'';
  END IF;
  IF b.status IN (''closed'', ''cancelled'') THEN');

-- ---------------------------------------------------------------------------
-- 9. Ratings
-- ---------------------------------------------------------------------------
SELECT public.tt_patch('public.submit_review',
  '  INSERT INTO public.reviews(', '  IF p_rating <= 3 AND length(trim(coalesce(p_comment, ''''))) < 10 THEN
    RAISE EXCEPTION ''Tell us what went wrong (at least 10 characters), so our team can look at it.'' USING ERRCODE = ''P0001'';
  END IF;
  INSERT INTO public.reviews(',
  'IF p_rating <= 2 THEN', 'IF p_rating <= 3 THEN');
CREATE FUNCTION public.handle_review(p_review_id uuid, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.has_permission('complaints.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(p_note, ''))) < 3 THEN RAISE EXCEPTION 'Write what you did about it.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_not_own((SELECT booking_id FROM public.reviews WHERE id = p_review_id));
  UPDATE public.reviews SET handled_at = now(), handled_by = auth.uid(), handled_note = trim(p_note) WHERE id = p_review_id AND handled_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'This rating has already been handled.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_audit('review.handled', 'reviews', p_review_id, jsonb_build_object('note', trim(p_note)));
END $$;

-- ---------------------------------------------------------------------------
-- 10. Paying Pros their share
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.tt_pro_payable(p_pro_id uuid, OUT earned integer, OUT paid integer) RETURNS record
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  -- One share per Pro and booking: an extra share never comes on top of the ordinary one.
  SELECT (SELECT coalesce(sum(f.pro_paise), 0)::integer FROM public.visit_fees f JOIN public.bookings b ON b.id = f.booking_id WHERE f.pro_id = p_pro_id AND f.status = 'confirmed' AND b.flow = 2)
       + (SELECT coalesce(sum(x.amount_paise), 0)::integer FROM public.extra_visit_shares x WHERE x.pro_id = p_pro_id AND x.status = 'approved'
            AND NOT EXISTS (SELECT 1 FROM public.visit_fees f WHERE f.booking_id = x.booking_id AND f.pro_id = x.pro_id AND f.status = 'confirmed')),
         (SELECT coalesce(sum(amount_paise), 0)::integer FROM public.pro_payouts WHERE pro_id = p_pro_id);
$$;
CREATE FUNCTION public.pro_payables() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'upi_id', p.bank_upi_id, 'earned', d.earned / 100.0, 'paid', d.paid / 100.0, 'owed', (d.earned - d.paid) / 100.0,
    'last_paid_at', (SELECT max(paid_at) FROM public.pro_payouts x WHERE x.pro_id = p.id)) ORDER BY d.earned - d.paid DESC, p.full_name), '[]'::jsonb)
    FROM public.pros p CROSS JOIN LATERAL public.tt_pro_payable(p.id) d WHERE d.earned > 0 OR d.paid > 0);
END $$;
CREATE FUNCTION public.record_pro_payout(p_pro_id uuid, p_amount numeric, p_reference text, p_note text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.pros%ROWTYPE; d record; v_paise integer := round(p_amount * 100); v_id uuid;
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.pros WHERE id = p_pro_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pro not found.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO d FROM public.tt_pro_payable(p.id);
  IF v_paise IS NULL OR v_paise <= 0 OR v_paise > d.earned - d.paid THEN RAISE EXCEPTION 'You owe this Pro ₹%. Enter up to that amount.', trim_scale((d.earned - d.paid) / 100.0) USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reference, ''))) < 4 THEN RAISE EXCEPTION 'Enter the UPI transaction number.' USING ERRCODE = 'P0001'; END IF;
  BEGIN
    INSERT INTO public.pro_payouts(pro_id, amount_paise, reference, note, paid_by) VALUES (p.id, v_paise, trim(p_reference), nullif(trim(p_note), ''), auth.uid()) RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'That transaction number is already recorded.' USING ERRCODE = 'P0001'; END;
  PERFORM public.tt_notify(p.user_id, 'payout.sent', 'We paid you ₹' || trim_scale(v_paise / 100.0), 'Your share of visit charges. Transaction ' || trim(p_reference) || '.', '/pro/earnings', 'pro_payouts', v_id, 'payout:' || v_id);
  PERFORM public.tt_audit('payout.recorded', 'pro_payouts', v_id, jsonb_build_object('pro_id', p.id, 'amount', v_paise / 100.0, 'reference', trim(p_reference)));
END $$;
CREATE FUNCTION public.extra_shares() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'booking_id', b.id, 'reference', b.reference, 'pro', p.full_name, 'first_pro', q.full_name, 'amount', x.amount_paise / 100.0, 'created_at', x.created_at,
      'reason', (SELECT h.note FROM public.booking_status_history h WHERE h.booking_id = b.id AND h.event = 'release_reason' AND h.created_at < x.created_at ORDER BY h.created_at DESC, h.id DESC LIMIT 1)) ORDER BY x.created_at), '[]'::jsonb)
    FROM public.extra_visit_shares x JOIN public.bookings b ON b.id = x.booking_id JOIN public.pros p ON p.id = x.pro_id JOIN public.pros q ON q.id = x.first_pro_id WHERE x.status = 'pending');
END $$;
CREATE FUNCTION public.decide_extra_share(p_id uuid, p_approve boolean, p_note text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE x public.extra_visit_shares%ROWTYPE; v_note text := nullif(trim(coalesce(p_note, '')), ''); u uuid; v_ref text;
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT user_id INTO u FROM public.pros WHERE id = (SELECT pro_id FROM public.extra_visit_shares WHERE id = p_id) FOR NO KEY UPDATE;
  SELECT * INTO x FROM public.extra_visit_shares WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Share not found.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_not_own(x.booking_id);
  IF x.status <> 'pending' THEN RAISE EXCEPTION 'This has already been decided.' USING ERRCODE = 'P0001'; END IF;
  IF p_approve IS NULL OR (NOT p_approve AND length(coalesce(v_note, '')) < 5) THEN RAISE EXCEPTION 'Say why. The Pro will see it.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.extra_visit_shares SET status = CASE WHEN p_approve THEN 'approved' ELSE 'declined' END, decided_at = now(), decided_by = auth.uid(), note = v_note WHERE id = x.id;
  SELECT reference INTO v_ref FROM public.bookings WHERE id = x.booking_id;
  PERFORM public.tt_notify(u, 'visit_share.decided', v_ref || CASE WHEN p_approve THEN ': your visit share is added' ELSE ': no visit share for this one' END,
    CASE WHEN p_approve THEN '₹' || trim_scale(x.amount_paise / 100.0) || ' will be in your next payout.' ELSE v_note END, '/pro/earnings', 'bookings', x.booking_id, 'visit_share:' || x.id);
  PERFORM public.tt_audit('visit_share.' || CASE WHEN p_approve THEN 'approved' ELSE 'declined' END, 'extra_visit_shares', x.id, jsonb_build_object('booking_id', x.booking_id, 'pro_id', x.pro_id, 'amount', x.amount_paise / 100.0, 'note', v_note));
END $$;
-- A second share comes out of our part.
SELECT public.tt_patch('public.visit_fee_totals',
  'jsonb_build_object(''platform'', coalesce(sum(platform_paise), 0) / 100.0', 'jsonb_build_object(''platform'', (coalesce(sum(platform_paise), 0) - (SELECT coalesce(sum(amount_paise), 0) FROM public.extra_visit_shares WHERE status = ''approved'')) / 100.0',
  '''pros'', coalesce(sum(pro_paise), 0) / 100.0', '''pros'', (coalesce(sum(pro_paise), 0) + (SELECT coalesce(sum(amount_paise), 0) FROM public.extra_visit_shares WHERE status = ''approved'')) / 100.0');
CREATE FUNCTION public.my_payouts() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('earned', d.earned / 100.0, 'paid', d.paid / 100.0, 'owed', (d.earned - d.paid) / 100.0,
    'checking', (SELECT coalesce(sum(x.amount_paise), 0) / 100.0 FROM public.extra_visit_shares x WHERE x.pro_id = p.id AND x.status = 'pending'),
    'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'amount', x.amount_paise / 100.0, 'reference', x.reference, 'paid_at', x.paid_at) ORDER BY x.paid_at DESC), '[]'::jsonb) FROM public.pro_payouts x WHERE x.pro_id = p.id))
  FROM public.pros p CROSS JOIN LATERAL public.tt_pro_payable(p.id) d WHERE p.user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- 11. The open pool is gone; what used it now goes to our team
-- ---------------------------------------------------------------------------
DROP FUNCTION public.claim_booking(uuid);
DROP FUNCTION public.open_jobs();
SELECT public.tt_patch('public.resolve_visit_fee',
  'PERFORM public.tt_notify_pool(b.id);', 'PERFORM public.tt_request_assignment(b.id, ''Needs another Pro:'');',
  'UPDATE public.bookings SET status = ''open'', pro_id = NULL', 'UPDATE public.bookings SET status = ''open'', flow = 2, pro_id = NULL',
  'We are finding you another Pro.', 'We are choosing another Pro for you.',
  'can go back to other Pros', 'can go to another Pro');
SELECT public.tt_patch('public.create_revisit',
  'public.tt_next_reference(''booking'', ''TT'')', 'public.tt_next_booking_reference()',
  'v_range := public.tt_check_slot(p_date, p_slot);
  SELECT id INTO v_offer FROM public.pros WHERE id = o.pro_id AND status = ''approved'';', 'v_range := public.tt_check_slot(p_date, p_slot, NULL, o.category_id, o.pincode, o.lat, o.lng, o.society_id, o.customer_id);',
  'offered_pro_id, offer_expires_at)', 'society_id, flow)',
  'o.id, v_offer,
    CASE WHEN v_offer IS NOT NULL THEN now() + make_interval(mins => s.revisit_offer_minutes) END)', 'o.id, o.society_id, 2)',
  '  IF v_offer IS NOT NULL THEN
    SELECT user_id INTO u FROM public.pros WHERE id = v_offer;
    PERFORM public.tt_notify(u, ''job.revisit_offer'', ''Revisit offered to you · '' || v_ref,
      ''Your customer from '' || o.reference || '' needs a revisit (free). Claim it within '' || s.revisit_offer_minutes || '' minutes.'',
      ''/pro/pool'', ''bookings'', n.id, ''revisit:'' || n.id);
  ELSE
    PERFORM public.tt_notify_pool(n.id);
  END IF;', '  PERFORM public.tt_request_assignment(n.id, ''Free revisit:'');',
  ', ''offered_pro_id'', v_offer', '', ', ''offered_to'', v_offer', '',
  'v_range tstzrange; v_ref text; v_offer uuid; u uuid;', 'v_range tstzrange; v_ref text;',
  'n public.bookings%ROWTYPE; s public.app_settings := public.tt_settings();', 'n public.bookings%ROWTYPE;');
DROP FUNCTION public.tt_notify_pool(uuid);
DROP FUNCTION public.tt_pro_matches(public.pros, public.bookings);

-- A customer who chats on WhatsApp can cancel only what they could cancel on the site.
SELECT public.tt_patch('public.tt_wa_propose', 'b.status NOT IN (''open'', ''assigned'')', '(b.status NOT IN (''open'', ''assigned'') OR (b.flow = 2 AND b.status <> ''open''))');

-- Tells our team once about one thing on one booking. The same thing again is
-- silent; a new occurrence (another time, another payment) has another key.
CREATE FUNCTION public.tt_alert_once(p_permission text, p_event text, p_title text, p_body text, p_booking_id uuid, p_key text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_key text := p_event || ':' || p_booking_id || ':' || p_key;
BEGIN
  IF EXISTS (SELECT 1 FROM public.notifications WHERE entity_id = p_booking_id AND event = p_event AND dedupe_key = v_key) THEN RETURN 0; END IF;
  PERFORM public.tt_alert_staff(p_permission, p_event, p_title, p_body, '/admin/jobs/' || p_booking_id, 'bookings', p_booking_id, v_key);
  RETURN 1;
END $$;
CREATE INDEX IF NOT EXISTS notifications_entity ON public.notifications(entity_id, event);

CREATE OR REPLACE FUNCTION public.tt_sweep_jobs() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE s public.app_settings := public.tt_settings(); b public.bookings%ROWTYPE; v_flagged integer := 0; v_missed integer := 0; v_unverified integer := 0; v_stuck integer := 0; v_payments integer := 0; v_invalid integer := 0; r record;
BEGIN
  FOR b IN SELECT * FROM public.bookings WHERE status = 'open' AND unclaimed_alerted_at IS NULL AND preferred_end > now()
           AND created_at < now() - make_interval(mins => s.unclaimed_alert_minutes) FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.bookings SET unclaimed_alerted_at = now() WHERE id = b.id;
    PERFORM public.tt_alert_staff('bookings.assign', 'job.unclaimed', 'Still waiting for approval: ' || b.reference,
      (b.address->>'area') || ', ' || public.tt_fmt_when(b.preferred_start) || '. The customer has been waiting ' || s.unclaimed_alert_minutes || ' minutes.',
      '/admin/jobs/' || b.id, 'bookings', b.id, 'job.unclaimed:' || b.id);
    v_flagged := v_flagged + 1;
  END LOOP;
  -- The visit time is over and nobody set off. Never leave it silent.
  FOR b IN SELECT * FROM public.bookings WHERE status IN ('open', 'assigned') AND preferred_end <= now() AND missed_alerted_at IS NULL
           ORDER BY preferred_end LIMIT 200 FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.bookings SET missed_alerted_at = now() WHERE id = b.id;
    PERFORM public.tt_notify(b.customer_id, 'booking.missed',
      b.reference || CASE WHEN b.status = 'open' THEN ': we could not confirm a Pro in time' WHEN b.flow = 2 AND b.visit_payment_status IN ('due', 'checking') THEN ': the visit did not happen' ELSE ': has your Pro come?' END,
      CASE WHEN b.status = 'open' THEN 'Sorry about that. Choose a new time or cancel.' || CASE WHEN b.visit_payment_status = 'paid' THEN ' Your visit charge stays with this booking.' ELSE ' You have not been charged.' END
        WHEN b.flow = 2 AND b.visit_payment_status = 'due' THEN 'The visit charge was not paid in time, so your Pro did not set off. Choose a new time.'
        WHEN b.flow = 2 THEN 'Your visit time has passed. Choose a new time, or ask us to cancel.'
        ELSE 'Your visit time has passed and your Pro has not set off. Call them, choose a new time or cancel free.' END,
      '/app/jobs/' || b.id, 'bookings', b.id, 'booking.missed:' || b.id || ':' || extract(epoch FROM b.preferred_end)::bigint);
    PERFORM public.tt_alert_staff('bookings.assign', 'job.missed',
      CASE WHEN b.status = 'open' THEN 'Not approved in time: ' ELSE 'Pro has not set off: ' END || b.reference,
      (b.address->>'area') || ', ' || public.tt_fmt_when(b.preferred_start) || '. Call the customer.',
      '/admin/jobs/' || b.id, 'bookings', b.id, 'job.missed:' || b.id || ':' || extract(epoch FROM b.preferred_end)::bigint);
    v_missed := v_missed + 1;
  END LOOP;
  -- Set off but never arrived, or still working long after the usual time.
  FOR r IN SELECT x.id, x.reference, x.address, x.preferred_start, x.preferred_end, x.status, c.estimated_duration_minutes AS mins, h.at FROM public.bookings x JOIN public.service_categories c ON c.id = x.category_id
      LEFT JOIN LATERAL (SELECT max(created_at) AS at FROM public.booking_status_history WHERE booking_id = x.id AND to_status = 'arrived' AND from_status = 'on_the_way') h ON true
      WHERE x.flow = 2 AND ((x.status = 'on_the_way' AND x.preferred_end < now() - make_interval(mins => s.late_alert_minutes))
        OR (x.status IN ('arrived', 'in_progress', 'awaiting_approval') AND coalesce(h.at, x.preferred_start) < now() - make_interval(mins => c.estimated_duration_minutes + s.overrun_alert_minutes)))
      ORDER BY x.preferred_end LIMIT 500 LOOP
    IF r.status = 'on_the_way' THEN
      v_stuck := v_stuck + public.tt_alert_once('bookings.assign', 'job.late', 'Pro has not arrived: ' || r.reference, (r.address->>'area') || ', ' || public.tt_fmt_when(r.preferred_start)
        || '. Call the Pro and the customer. You can take the job back and choose another Pro.', r.id, extract(epoch FROM r.preferred_end)::bigint::text);
    ELSE
      v_stuck := v_stuck + public.tt_alert_once('bookings.assign', 'job.overrun', 'Work not finished in time: ' || r.reference, (r.address->>'area') || '. It usually takes ' || r.mins || ' minutes. '
        || CASE WHEN r.status = 'awaiting_approval' THEN 'The customer still has to answer the estimate.' ELSE 'Call the Pro and the customer.' END, r.id, extract(epoch FROM coalesce(r.at, r.preferred_start))::bigint::text);
    END IF;
  END LOOP;
  -- Money that has been waiting too long: the visit charge, our own check of
  -- it, a refund we owe, and the bill for finished work.
  FOR r IN SELECT x.id, x.reference, x.customer_id, k.kind, k.since FROM public.bookings x CROSS JOIN LATERAL (
        SELECT CASE WHEN x.status = 'assigned' AND x.visit_payment_status = 'due' THEN 'unpaid' WHEN x.visit_payment_status = 'checking' THEN 'unchecked'
                    WHEN x.visit_payment_status = 'refund_due' THEN 'refund' WHEN x.status = 'closed' AND EXISTS (SELECT 1 FROM public.payments p WHERE p.booking_id = x.id AND p.amount_payable > p.amount_paid) THEN 'bill' END AS kind,
               CASE WHEN x.visit_payment_status = 'checking' THEN (SELECT max(submitted_at) FROM public.visit_payments v WHERE v.booking_id = x.id AND v.status = 'submitted')
                    WHEN x.visit_payment_status = 'refund_due' THEN coalesce(x.cancelled_at, x.updated_at) WHEN x.status = 'closed' THEN x.closed_at
                    ELSE greatest(x.claimed_at, (SELECT max(decided_at) FROM public.visit_payments v WHERE v.booking_id = x.id AND v.status = 'rejected')) END AS since) k
      WHERE x.flow = 2 AND (x.visit_payment_status IN ('due', 'checking', 'refund_due') OR (x.status = 'closed' AND x.closed_at > now() - interval '60 days'))
        AND k.kind IS NOT NULL AND k.since < now() - CASE WHEN k.kind IN ('refund', 'bill') THEN make_interval(hours => s.unsettled_alert_hours) ELSE make_interval(mins => s.payment_alert_minutes) END
      ORDER BY k.since LIMIT 500 LOOP
    IF r.kind = 'unpaid' THEN
      IF public.tt_rating_due(r.id) IS NOT NULL THEN
        PERFORM public.tt_notify(r.customer_id, 'visit_payment.reminder', r.reference || ': rate your last visit to go on', 'Then pay the visit charge, and your Pro can set off.', '/app/jobs/' || r.id, 'bookings', r.id, 'visit_payment.reminder:' || r.id || ':' || extract(epoch FROM r.since)::bigint);
      ELSE
        PERFORM public.tt_notify(r.customer_id, 'visit_payment.reminder', r.reference || ': your visit charge is waiting', 'Your Pro can set off once it is paid and checked.', '/app/jobs/' || r.id, 'bookings', r.id, 'visit_payment.reminder:' || r.id || ':' || extract(epoch FROM r.since)::bigint);
      END IF;
    END IF;
    v_payments := v_payments + public.tt_alert_once(CASE r.kind WHEN 'unpaid' THEN 'bookings.assign' WHEN 'refund' THEN 'payments.refund' WHEN 'bill' THEN 'payments.record' ELSE 'visit_fees.manage' END, 'payment.pending',
      r.reference || CASE r.kind WHEN 'unpaid' THEN ': visit charge still not paid' WHEN 'unchecked' THEN ': a payment is waiting for your check' WHEN 'refund' THEN ': refund still not sent' ELSE ': the work is not paid yet' END,
      CASE r.kind WHEN 'unpaid' THEN 'We reminded the customer. Call them if the visit is soon.' WHEN 'unchecked' THEN 'The Pro can''t set off until you check it.' WHEN 'refund' THEN 'Send the money back and record it, or keep the charge and say why.' ELSE 'Ask the Pro whether the customer paid, then record it.' END,
      r.id, r.kind || ':' || extract(epoch FROM r.since)::bigint);
  END LOOP;
  -- Combinations that should never happen. If one does, somebody has to look.
  FOR r IN SELECT x.id, x.reference, k.why FROM public.bookings x CROSS JOIN LATERAL (SELECT CASE
        WHEN x.status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval', 'work_completed') AND x.pro_id IS NULL THEN 'it has no Pro'
        WHEN x.status = 'open' AND x.pro_id IS NOT NULL THEN 'it waits for approval but already has a Pro'
        WHEN x.status IN ('on_the_way', 'arrived', 'in_progress', 'awaiting_approval', 'work_completed') AND x.visit_fee > 0 AND x.visit_payment_status IN ('not_due', 'due', 'checking') THEN 'the visit started without a confirmed visit charge'
        WHEN x.visit_payment_status = 'checking' AND NOT EXISTS (SELECT 1 FROM public.visit_payments v WHERE v.booking_id = x.id AND v.status = 'submitted') THEN 'it waits for a payment check, but there is no payment to check'
        WHEN x.status = 'assigned' AND public.tt_visit_concern(x.pro_id, x.society_id) <> 'a safety check is open or failed' THEN 'its Pro may not start it (' || public.tt_visit_concern(x.pro_id, x.society_id) || ')'
        WHEN x.status = 'work_completed' AND x.completed_at IS NULL THEN 'it is finished without a finish time' END AS why) k
      WHERE x.flow = 2 AND (x.status NOT IN ('closed', 'cancelled') OR x.visit_payment_status = 'checking') AND k.why IS NOT NULL AND x.updated_at < now() - interval '5 minutes' LIMIT 500 LOOP
    v_invalid := v_invalid + public.tt_alert_once('bookings.manage', 'job.invalid_state', r.reference || ' needs a look', 'Something doesn''t fit: ' || r.why || '.', r.id, md5(r.why));
  END LOOP;
  -- Done, but the customer never gave the code.
  FOR b IN SELECT * FROM public.bookings WHERE status = 'work_completed' AND flow = 2 AND completion_alerted_at IS NULL AND completed_at < now() - make_interval(hours => s.unsettled_alert_hours)
           LIMIT 200 FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.bookings SET completion_alerted_at = now() WHERE id = b.id;
    PERFORM public.tt_alert_staff('bookings.manage', 'completion.unverified', b.reference || ': still no completion code', 'Ask the customer whether the work is done, then close the job.',
      '/admin/jobs/' || b.id, 'bookings', b.id, 'completion.unverified:' || b.id || ':' || extract(epoch FROM b.completed_at)::bigint);
    v_unverified := v_unverified + 1;
  END LOOP;
  PERFORM public.tt_sweep_visit_fees();
  RETURN jsonb_build_object('unclaimed_flagged', v_flagged, 'missed', v_missed, 'unverified', v_unverified, 'stuck', v_stuck, 'payments', v_payments, 'invalid', v_invalid);
END $$;

-- ---------------------------------------------------------------------------
-- 12. What the screens read
-- ---------------------------------------------------------------------------
-- One page of the caller's own bookings, with the bill and their rating.
CREATE FUNCTION public.my_bookings(p_filter text DEFAULT 'all', p_limit integer DEFAULT 10, p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH mine AS (SELECT * FROM public.bookings b WHERE b.customer_id = auth.uid() AND CASE p_filter WHEN 'active' THEN b.status NOT IN ('closed', 'cancelled')
      WHEN 'completed' THEN b.status = 'closed' WHEN 'cancelled' THEN b.status = 'cancelled' ELSE true END),
  page AS (SELECT * FROM mine ORDER BY created_at DESC, id LIMIT greatest(1, least(p_limit, 50)) OFFSET greatest(p_offset, 0))
  SELECT jsonb_build_object('total', (SELECT count(*) FROM mine), 'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', b.id, 'reference', b.reference, 'status', b.status, 'priority', b.priority, 'flow', b.flow, 'category', jsonb_build_object('name', c.name, 'icon', c.icon), 'subcategory', sc.name,
      'preferred_start', b.preferred_start, 'preferred_end', b.preferred_end, 'created_at', b.created_at, 'closed_at', b.closed_at,
      'address', concat_ws(', ', b.address->>'line1', b.address->>'area'), 'area', concat_ws(', ', b.address->>'area', b.address->>'city'), 'pro', p.full_name,
      'visit_payment_status', b.visit_payment_status, 'review_started_at', b.review_started_at, 'rejected_at', b.rejected_at, 'visit_fee', b.visit_fee,
      'payable', m.amount_payable, 'paid', m.amount_paid, 'refunded', m.amount_refunded, 'rating', r.rating, 'comment', r.comment) ORDER BY b.created_at DESC, b.id), '[]'::jsonb)
    FROM page b JOIN public.service_categories c ON c.id = b.category_id LEFT JOIN public.service_subcategories sc ON sc.id = b.subcategory_id
    LEFT JOIN public.pros p ON p.id = b.pro_id LEFT JOIN public.payments m ON m.booking_id = b.id LEFT JOIN public.reviews r ON r.booking_id = b.id));
$$;

DROP FUNCTION public.pro_jobs(uuid, boolean, integer);
CREATE FUNCTION public.pro_jobs(p_booking_id uuid DEFAULT NULL, p_active boolean DEFAULT NULL, p_limit integer DEFAULT 100)
RETURNS TABLE(id uuid, reference text, status public.booking_status, priority public.booking_priority, source public.booking_source, description text, category_id uuid, category text, category_icon text, issue text, area text, city text, pincode text, preferred_start timestamptz, preferred_end timestamptz, pro_id uuid, claimed_at timestamptz, assigned_by_staff boolean, pricing_type public.pricing_type, base_amount numeric, revisit_of uuid, cancel_reason text, created_at timestamptz, completed_at timestamptz, flow smallint, visit_payment_status text, visit_paid_at timestamptz, approved_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT b.id, b.reference, b.status, b.priority, b.source, b.description, c.id, c.name, c.icon, sc.name,
    b.address->>'area', b.address->>'city', b.pincode, b.preferred_start, b.preferred_end,
    b.pro_id, b.claimed_at, b.assigned_by IS NOT NULL, b.pricing_type, b.base_amount,
    b.revisit_of, b.cancel_reason, b.created_at, b.completed_at, b.flow, b.visit_payment_status::text, b.visit_paid_at, b.approved_at
  FROM public.bookings b
  JOIN public.pros p ON p.id = b.pro_id AND p.user_id = auth.uid()
  JOIN public.service_categories c ON c.id = b.category_id
  LEFT JOIN public.service_subcategories sc ON sc.id = b.subcategory_id
  WHERE (p_booking_id IS NULL OR b.id = p_booking_id)
    AND (p_active IS NULL OR p_active = (b.status NOT IN ('closed', 'cancelled')))
  ORDER BY CASE WHEN p_active IS NOT FALSE THEN b.preferred_start END ASC, b.preferred_start DESC
  LIMIT greatest(1, least(coalesce(p_limit, 100), 200));
$$;

-- The customer sees which society approved the Pro at their door.
SELECT public.tt_patch('public.booking_pro_card', '''experience_years'', p.experience_years,',
  '''experience_years'', p.experience_years, ''societies'', (SELECT string_agg(s.name, '', '' ORDER BY (s.id = b.society_id) DESC, s.name) FROM public.society_pros m JOIN public.society s ON s.id = m.society_id WHERE m.pro_id = p.id AND m.status = ''approved''),');

-- ---------------------------------------------------------------------------
-- 13. Who can call what
-- ---------------------------------------------------------------------------
SELECT public.tt_seal();
SELECT public.tt_expose('can_upload_draft', 'booking_slots', 'slot_capacity', 'save_address', 'create_booking', 'start_booking_review', 'assign_booking', 'take_back_booking', 'reject_booking', 'suggest_pros',
  'booking_visit_payment', 'submit_visit_payment', 'review_visit_payment', 'waive_visit_charge', 'keep_visit_charge', 'request_cancellation', 'decide_cancellation',
  'office_confirm_arrival', 'my_completion_code', 'resend_completion_code', 'confirm_completion', 'handle_review', 'rating_due', 'approve_society_change', 'extra_shares', 'decide_extra_share', 'pro_payables', 'record_pro_payout', 'my_payouts', 'my_bookings', 'pro_jobs');
REVOKE ALL ON FUNCTION public.visit_charge(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.visit_charge(boolean) TO anon, authenticated, service_role;
