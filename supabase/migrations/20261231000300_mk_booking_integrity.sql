-- =============================================================================
-- Booking integrity: concurrency-safe claiming and posting, no self-dealing,
-- custom requests ("Something else") priced only by an approved estimate, and
-- the visit charge the customer agreed to saved on the booking.
-- =============================================================================
BEGIN;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS idempotency_key uuid,
  -- Visit charge agreed when booking. 0 for jobs booked before it existed and
  -- for free revisits, so it is never charged without having been shown.
  ADD COLUMN IF NOT EXISTS visit_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (visit_fee >= 0);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_idempotency ON public.bookings(customer_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

-- How the visit charge is split is internal: this table has no policy and no
-- grant for anon/authenticated. The public amount comes from visit_charge().
CREATE TABLE IF NOT EXISTS public.visit_fee_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  amount_paise integer NOT NULL CHECK (amount_paise >= 0),
  platform_paise integer NOT NULL CHECK (platform_paise >= 0),
  pro_paise integer NOT NULL CHECK (pro_paise >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (platform_paise + pro_paise = amount_paise)
);
ALTER TABLE public.visit_fee_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.visit_fee_config FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.visit_fee_config TO service_role;
INSERT INTO public.visit_fee_config(amount_paise, platform_paise, pro_paise) VALUES (5000, 2000, 3000) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.visit_charge()
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT round(amount_paise / 100.0, 2) FROM public.visit_fee_config WHERE id), 0);
$$;
REVOKE ALL ON FUNCTION public.visit_charge() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.visit_charge() TO anon, authenticated;

-- Custom requests never get a list price: the Pro inspects and sends an estimate.
CREATE OR REPLACE FUNCTION public.tt_price_for(p_category_id uuid, p_subcategory_id uuid)
RETURNS TABLE (pricing_type public.pricing_type, amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT 'quotation'::public.pricing_type, 0::numeric
  WHERE EXISTS (SELECT 1 FROM public.service_subcategories o WHERE o.id = p_subcategory_id AND o.is_other)
  UNION ALL
  (SELECT sp.pricing_type, sp.amount FROM public.service_pricing sp
  WHERE NOT EXISTS (SELECT 1 FROM public.service_subcategories o WHERE o.id = p_subcategory_id AND o.is_other)
    AND sp.is_active AND (sp.subcategory_id = p_subcategory_id OR (sp.category_id = p_category_id AND sp.subcategory_id IS NULL))
  ORDER BY (sp.subcategory_id IS NOT NULL) DESC
  LIMIT 1);
$$;

-- Nobody can take a job they posted themselves (self-reviews, visit-fee abuse).
CREATE OR REPLACE FUNCTION public.tt_pro_matches(p public.pros, b public.bookings)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.status = 'approved' AND p.user_id <> b.customer_id AND p.availability = 'available'
    AND EXISTS (SELECT 1 FROM public.pro_skills k WHERE k.pro_id = p.id AND k.category_id = b.category_id)
    AND NOT EXISTS (SELECT 1 FROM public.booking_pro_exclusions x WHERE x.booking_id = b.id AND x.pro_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM public.pro_leaves l WHERE l.pro_id = p.id
                    AND (b.preferred_start AT TIME ZONE public.tt_tz())::date BETWEEN l.starts_on AND l.ends_on)
    AND CASE
      WHEN b.offered_pro_id IS NOT NULL AND b.offer_expires_at > now() THEN b.offered_pro_id = p.id
      ELSE (b.lat IS NOT NULL AND p.base_lat IS NOT NULL AND public.tt_distance_km(b.lat, b.lng, p.base_lat, p.base_lng) <= p.radius_km)
        OR b.pincode = p.base_pincode OR b.pincode = ANY (p.service_pincodes)
    END;
$$;

-- Serialises bookings for one slot so the per-slot limit holds under load.
-- VOLATILE, so the count after the lock sees bookings committed while waiting.
CREATE OR REPLACE FUNCTION public.tt_check_slot(p_date date, p_slot time, p_exclude_booking uuid DEFAULT NULL)
RETURNS tstzrange LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.app_settings := public.tt_settings();
  v_today date := (now() AT TIME ZONE s.timezone)::date;
  v_start timestamptz;
  v_taken integer;
BEGIN
  IF p_date IS NULL OR p_slot IS NULL THEN RAISE EXCEPTION 'Choose a date and time for the visit.' USING ERRCODE = 'P0001'; END IF;
  IF p_date < v_today OR p_date > v_today + s.booking_horizon_days THEN
    RAISE EXCEPTION 'Choose a date within the next % days.', s.booking_horizon_days USING ERRCODE = 'P0001';
  END IF;
  IF NOT (extract(isodow FROM p_date)::smallint = ANY (s.working_days)) THEN
    RAISE EXCEPTION 'We do not schedule visits on that day.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.holidays h WHERE h.holiday_on = p_date) THEN
    RAISE EXCEPTION 'That day is a holiday. Please choose another day.' USING ERRCODE = 'P0001';
  END IF;
  IF p_slot < s.work_start OR p_slot + make_interval(mins => s.slot_minutes) > s.work_end
     OR (extract(epoch FROM (p_slot - s.work_start))::integer / 60) % s.slot_minutes <> 0 THEN
    RAISE EXCEPTION 'That time slot is not available.' USING ERRCODE = 'P0001';
  END IF;
  v_start := (p_date + p_slot) AT TIME ZONE s.timezone;
  IF v_start <= now() THEN RAISE EXCEPTION 'That time has already passed. Please choose a later slot.' USING ERRCODE = 'P0001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('tt_slot:' || extract(epoch FROM v_start)::bigint, 0));
  SELECT count(*) INTO v_taken FROM public.bookings b
  WHERE b.preferred_start = v_start AND b.status <> 'cancelled' AND b.priority <> 'emergency' AND b.id IS DISTINCT FROM p_exclude_booking;
  IF v_taken >= s.max_bookings_per_slot THEN RAISE EXCEPTION 'That slot is fully booked. Please choose another time.' USING ERRCODE = 'P0001'; END IF;
  RETURN tstzrange(v_start, v_start + make_interval(mins => s.slot_minutes), '[)');
END $$;

DROP FUNCTION IF EXISTS public.create_booking(uuid, uuid, uuid, text, public.booking_priority, date, time);
CREATE OR REPLACE FUNCTION public.create_booking(
  p_address_id uuid, p_category_id uuid, p_subcategory_id uuid, p_description text,
  p_priority public.booking_priority DEFAULT 'normal', p_date date DEFAULT NULL, p_slot time DEFAULT NULL,
  p_idempotency_key uuid DEFAULT NULL, p_accepted_visit_fee numeric DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.addresses%ROWTYPE;
  c public.service_categories%ROWTYPE;
  s public.app_settings := public.tt_settings();
  v_range tstzrange;
  v_price record;
  v_ref text;
  v_dup text;
  b public.bookings%ROWTYPE;
  v_pros integer;
  u uuid;
  v_fee numeric := public.visit_charge();
  v_other boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  -- One booking at a time per customer; a retry with the same key returns the
  -- first booking instead of making another.
  PERFORM pg_advisory_xact_lock(hashtextextended('tt_booking:' || auth.uid()::text, 0));
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO b FROM public.bookings WHERE customer_id = auth.uid() AND idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN jsonb_build_object('id', b.id, 'reference', b.reference, 'repeat', true); END IF;
  END IF;
  -- The charge itself always comes from the server; the caller only proves the
  -- customer was shown the current amount.
  IF v_fee > 0 AND p_accepted_visit_fee IS DISTINCT FROM v_fee THEN
    RAISE EXCEPTION 'A visit charge of ₹% applies. Refresh the page, check it and book again.', trim_scale(v_fee) USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO a FROM public.addresses WHERE id = p_address_id AND user_id = auth.uid() AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose one of your saved addresses.' USING ERRCODE = 'P0001'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.service_areas WHERE pincode = a.pincode AND is_active) THEN
    RAISE EXCEPTION 'We do not serve pincode % yet.', a.pincode USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO c FROM public.service_categories WHERE id = p_category_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'That service is not available.' USING ERRCODE = 'P0001'; END IF;
  IF p_subcategory_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.service_subcategories WHERE id = p_subcategory_id AND category_id = c.id AND is_active) THEN
    RAISE EXCEPTION 'Choose an issue type from the list.' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce((SELECT is_other FROM public.service_subcategories WHERE id = p_subcategory_id), false) INTO v_other;
  IF length(trim(coalesce(p_description, ''))) > 2000 THEN
    RAISE EXCEPTION 'Keep the description under 2000 characters.' USING ERRCODE = 'P0001';
  END IF;
  IF v_other AND length(trim(coalesce(p_description, ''))) < 10 THEN
    RAISE EXCEPTION 'Tell us a little more about the problem (at least 10 characters).' USING ERRCODE = 'P0001';
  END IF;
  IF length(trim(coalesce(p_description, ''))) < 5 THEN
    RAISE EXCEPTION 'Describe the problem in a few words (at least 5 characters).' USING ERRCODE = 'P0001';
  END IF;
  IF p_priority = 'emergency' THEN
    IF NOT (s.emergency_enabled AND c.allow_emergency) THEN
      RAISE EXCEPTION 'Emergency requests are not available for this service.' USING ERRCODE = 'P0001';
    END IF;
    v_range := tstzrange(now(), now() + make_interval(mins => c.estimated_duration_minutes), '[)');
  ELSE
    v_range := public.tt_check_slot(p_date, p_slot);
  END IF;
  SELECT reference INTO v_dup FROM public.bookings
  WHERE customer_id = auth.uid() AND address_id = a.id AND category_id = c.id AND subcategory_id IS NOT DISTINCT FROM p_subcategory_id
    AND (NOT (v_other OR p_subcategory_id IS NULL) OR lower(description) = lower(trim(p_description)))
    AND status NOT IN ('closed', 'cancelled') AND created_at > now() - interval '10 minutes' LIMIT 1;
  IF v_dup IS NOT NULL THEN RAISE EXCEPTION 'You posted this job a moment ago (%).', v_dup USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.bookings WHERE customer_id = auth.uid() AND created_at > now() - interval '1 day') >= 15 THEN
    RAISE EXCEPTION 'Too many requests today. Please contact support.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_price FROM public.tt_price_for(c.id, p_subcategory_id);
  v_ref := public.tt_next_reference('booking', 'TT');
  INSERT INTO public.bookings(reference, customer_id, address_id, address, pincode, lat, lng, category_id, subcategory_id,
    description, priority, status, preferred_start, preferred_end, pricing_type, base_amount, idempotency_key, visit_fee)
  VALUES (v_ref, auth.uid(), a.id,
    jsonb_build_object('label', a.label, 'contact_name', a.contact_name, 'contact_phone', a.contact_phone, 'line1', a.line1,
      'line2', a.line2, 'landmark', a.landmark, 'area', a.area, 'city', a.city, 'state', a.state, 'pincode', a.pincode),
    a.pincode, a.lat, a.lng, c.id, p_subcategory_id, trim(p_description), p_priority, 'open', lower(v_range), upper(v_range),
    coalesce(v_price.pricing_type, 'quotation'), coalesce(v_price.amount, 0), p_idempotency_key, v_fee)
  RETURNING * INTO b;

  PERFORM public.tt_booking_history(b, NULL, 'created', NULL);
  v_pros := public.tt_notify_pool(b.id);
  IF p_priority = 'emergency' OR v_pros = 0 THEN
    FOR u IN SELECT public.tt_users_with_permission('bookings.assign') LOOP
      PERFORM public.tt_notify(u, 'job.needs_attention',
        CASE WHEN p_priority = 'emergency' THEN 'EMERGENCY · ' ELSE 'No Pro nearby · ' END || c.name || ' ' || v_ref,
        a.area || ', ' || a.city || ' · ' || public.tt_fmt_when(b.preferred_start), '/admin/jobs/' || b.id, 'bookings', b.id, 'job.attention:' || b.id);
    END LOOP;
  END IF;
  PERFORM public.tt_audit('booking.created', 'bookings', b.id, jsonb_build_object('reference', v_ref, 'priority', p_priority, 'pros_notified', v_pros));
  RETURN jsonb_build_object('id', b.id, 'reference', v_ref, 'pros_notified', v_pros);
END $$;
REVOKE ALL ON FUNCTION public.create_booking(uuid, uuid, uuid, text, public.booking_priority, date, time, uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_booking(uuid, uuid, uuid, text, public.booking_priority, date, time, uuid, numeric) TO authenticated;

-- First eligible Pro to claim wins. Locks are always taken Pro first, then
-- job: the Pro lock makes the active-job limit and a simultaneous suspension
-- safe; the job lock makes the second claimer see "already taken".
CREATE OR REPLACE FUNCTION public.claim_booking(p_booking_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p public.pros%ROWTYPE;
  b public.bookings%ROWTYPE;
  s public.app_settings := public.tt_settings();
  v_active integer;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid() FOR NO KEY UPDATE;
  IF NOT FOUND OR p.status <> 'approved' THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p.availability <> 'available' THEN RAISE EXCEPTION 'Go on duty to claim jobs.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR b.status <> 'open' THEN RAISE EXCEPTION 'Another Pro has already taken this job.' USING ERRCODE = 'P0001'; END IF;
  IF b.preferred_end <= now() THEN RAISE EXCEPTION 'This job''s time has passed.' USING ERRCODE = 'P0001'; END IF;
  IF NOT public.tt_pro_matches(p, b) THEN RAISE EXCEPTION 'This job is not available to you.' USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO v_active FROM public.bookings
  WHERE pro_id = p.id AND status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval');
  IF v_active >= s.max_active_jobs_per_pro THEN
    RAISE EXCEPTION 'You already have % open jobs. Finish one before claiming more.', v_active USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    UPDATE public.bookings SET status = 'assigned', pro_id = p.id, claimed_at = now(), assigned_by = NULL,
      offered_pro_id = NULL, offer_expires_at = NULL
    WHERE id = b.id RETURNING * INTO b;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'You already have a job at that time.' USING ERRCODE = 'P0001';
  END;
  PERFORM public.tt_booking_history(b, 'open', 'claimed', p.full_name || ' will handle your request.');
  PERFORM public.tt_notify_booking(b.id, 'booking.assigned', b.reference || ': your Pro is ' || p.full_name,
    'Visit ' || public.tt_fmt_when(b.preferred_start) || '. You will see them on the map when they set off.', true, false, false);
  PERFORM public.tt_audit('booking.claimed', 'bookings', b.id, jsonb_build_object('pro_id', p.id));
  RETURN jsonb_build_object('id', b.id, 'reference', b.reference);
END $$;

CREATE OR REPLACE FUNCTION public.release_booking(p_booking_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.pros%ROWTYPE; b public.bookings%ROWTYPE; u uuid;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid() FOR NO KEY UPDATE;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF p.id IS NULL OR NOT FOUND OR b.pro_id IS DISTINCT FROM p.id THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status <> 'assigned' THEN RAISE EXCEPTION 'You can only release a job before you set off.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Tell us why you are releasing the job.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (b.id, p.id, 'released: ' || trim(p_reason))
  ON CONFLICT DO NOTHING;
  UPDATE public.bookings SET status = 'open', pro_id = NULL, claimed_at = NULL, assigned_by = NULL, unclaimed_alerted_at = NULL
  WHERE id = b.id RETURNING * INTO b;
  UPDATE public.pros SET releases_count = releases_count + 1 WHERE id = p.id;
  PERFORM public.tt_booking_history(b, 'assigned', 'released', 'Your Pro could not make it. We are finding another Pro.');
  PERFORM public.tt_booking_history(b, 'open', 'release_reason', p.full_name || ': ' || trim(p_reason), false);
  PERFORM public.tt_notify_booking(b.id, 'booking.released', b.reference || ': finding a new Pro',
    'Your Pro could not make it. We have sent your job to other Pros nearby.', true, false, false);
  IF b.preferred_start < now() + interval '3 hours' OR b.priority = 'emergency' THEN
    FOR u IN SELECT public.tt_users_with_permission('bookings.assign') LOOP
      PERFORM public.tt_notify(u, 'job.released', 'Released close to visit · ' || b.reference, p.full_name || ': ' || trim(p_reason),
        '/admin/jobs/' || b.id, 'bookings', b.id, 'job.released:' || b.id || ':' || p.id);
    END LOOP;
  END IF;
  PERFORM public.tt_notify_pool(b.id);
  PERFORM public.tt_audit('booking.released', 'bookings', b.id, jsonb_build_object('pro_id', p.id, 'reason', trim(p_reason)));
END $$;

CREATE OR REPLACE FUNCTION public.assign_booking(p_booking_id uuid, p_pro_id uuid, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; p public.pros%ROWTYPE; v_from public.booking_status; v_prev uuid; u uuid;
BEGIN
  IF NOT public.has_permission('bookings.assign') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.pros WHERE id = p_pro_id FOR NO KEY UPDATE;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  IF b.status NOT IN ('open', 'assigned') THEN
    RAISE EXCEPTION 'This job can no longer be reassigned — it is %.', lower(public.tt_status_label(b.status)) USING ERRCODE = 'P0001';
  END IF;
  IF p.id IS NULL OR p.status <> 'approved' THEN RAISE EXCEPTION 'Choose a verified Pro.' USING ERRCODE = 'P0001'; END IF;
  IF p.user_id = b.customer_id THEN RAISE EXCEPTION 'A Pro cannot be given their own job.' USING ERRCODE = 'P0001'; END IF;
  IF b.pro_id = p.id THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pro_skills k WHERE k.pro_id = p.id AND k.category_id = b.category_id) THEN
    RAISE EXCEPTION '% does not offer this service.', p.full_name USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pro_leaves l WHERE l.pro_id = p.id
             AND (b.preferred_start AT TIME ZONE public.tt_tz())::date BETWEEN l.starts_on AND l.ends_on) THEN
    RAISE EXCEPTION '% is on leave that day.', p.full_name USING ERRCODE = 'P0001';
  END IF;
  v_from := b.status; v_prev := b.pro_id;
  BEGIN
    UPDATE public.bookings SET status = 'assigned', pro_id = p.id, claimed_at = now(), assigned_by = auth.uid(),
      offered_pro_id = NULL, offer_expires_at = NULL
    WHERE id = b.id RETURNING * INTO b;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION '% already has a job at that time.', p.full_name USING ERRCODE = 'P0001';
  END;
  IF v_prev IS NOT NULL THEN
    INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (b.id, v_prev, 'reassigned by staff') ON CONFLICT DO NOTHING;
    SELECT user_id INTO u FROM public.pros WHERE id = v_prev;
    PERFORM public.tt_notify(u, 'booking.unassigned', b.reference || ': job reassigned', 'This job has been given to another Pro.',
      '/pro', 'bookings', b.id, 'unassigned:' || b.id || ':' || v_prev);
  END IF;
  PERFORM public.tt_booking_history(b, v_from, CASE WHEN v_prev IS NULL THEN 'assigned' ELSE 'reassigned' END,
    p.full_name || ' will handle your request.');
  IF nullif(trim(p_note), '') IS NOT NULL THEN PERFORM public.tt_booking_history(b, b.status, 'assign_note', trim(p_note), false); END IF;
  PERFORM public.tt_notify_booking(b.id, 'booking.assigned', 'New job ' || b.reference,
    'Assigned to you by the office. Visit ' || public.tt_fmt_when(b.preferred_start) || '.', false, false, true);
  PERFORM public.tt_notify_booking(b.id, 'booking.assigned', b.reference || ': your Pro is ' || p.full_name,
    'Visit ' || public.tt_fmt_when(b.preferred_start) || '.', true, false, false);
  PERFORM public.tt_audit('booking.assigned', 'bookings', b.id, jsonb_build_object('pro_id', p.id, 'previous_pro_id', v_prev));
END $$;

-- Lock order job, then estimate: the same as submit_estimate, so the two
-- cannot deadlock.
CREATE OR REPLACE FUNCTION public.decide_estimate(p_estimate_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  e public.booking_estimates%ROWTYPE; b public.bookings%ROWTYPE; v_cust boolean; v_office boolean;
  v_from public.booking_status; v_note text := nullif(trim(coalesce(p_note, '')), '');
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = (SELECT booking_id FROM public.booking_estimates WHERE id = p_estimate_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO e FROM public.booking_estimates WHERE id = p_estimate_id FOR UPDATE;
  v_cust := b.customer_id = auth.uid();
  v_office := public.has_permission('bookings.manage');
  IF NOT (v_cust OR v_office) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF e.status <> 'pending' OR b.status <> 'awaiting_approval' THEN
    RAISE EXCEPTION 'This estimate is no longer waiting for a decision.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_cust AND (v_note IS NULL OR length(v_note) < 3) THEN
    RAISE EXCEPTION 'Note how the customer gave their decision (e.g. "Approved by phone").' USING ERRCODE = 'P0001';
  END IF;
  IF NOT p_approve AND (v_note IS NULL OR length(v_note) < 3) THEN RAISE EXCEPTION 'Please say why the estimate is rejected.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.booking_estimates SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END::public.estimate_status, decided_at = now() WHERE id = e.id;
  INSERT INTO public.estimate_approvals(estimate_id, decision, note, decided_by)
  VALUES (e.id, CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END::public.estimate_status, v_note, auth.uid());
  v_from := b.status;
  UPDATE public.bookings SET status = 'in_progress' WHERE id = b.id RETURNING * INTO b;
  PERFORM public.tt_booking_history(b, v_from, CASE WHEN p_approve THEN 'estimate_approved' ELSE 'estimate_rejected' END,
    concat_ws(' — ', 'Estimate v' || e.version || CASE WHEN p_approve THEN ' approved' ELSE ' rejected' END, v_note));
  IF p_approve THEN PERFORM public.tt_sync_payment(b.id); END IF;
  PERFORM public.tt_notify_booking(b.id, CASE WHEN p_approve THEN 'estimate.approved' ELSE 'estimate.rejected' END,
    b.reference || ': estimate ' || CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    coalesce(v_note, CASE WHEN p_approve THEN 'Go ahead with the work.' ELSE 'The customer did not approve the estimate.' END),
    NOT v_cust, false, true);
  PERFORM public.tt_audit(CASE WHEN p_approve THEN 'estimate.approved' ELSE 'estimate.rejected' END, 'booking_estimates', e.id,
    jsonb_build_object('booking_id', b.id, 'total', e.total_amount, 'on_behalf', NOT v_cust, 'note', v_note));
END $$;

COMMIT;
