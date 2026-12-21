-- =============================================================================
-- Tap & Toggle v2 — Phase 3: booking workflow RPCs.
--
-- Every booking write goes through these SECURITY DEFINER functions. Each one
--   1. resolves the caller's rights in the booking's society,
--   2. validates the transition against the state machine,
--   3. writes the change, a status-history row, notifications and an audit row
-- in one transaction. Clients cannot write bookings tables directly.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Users (active members) of a society holding a permission.
CREATE OR REPLACE FUNCTION public.tt_users_with_permission(p_society_id uuid, p_permission text)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT m.user_id
  FROM public.society_members m
  JOIN public.user_roles ur ON ur.member_id = m.id
  JOIN public.role_permissions rp ON rp.role_id = ur.role_id
  WHERE m.society_id = p_society_id AND m.status = 'active' AND rp.permission_key = p_permission;
$$;
REVOKE ALL ON FUNCTION public.tt_users_with_permission(uuid, text) FROM PUBLIC, anon, authenticated;

-- In-app notification (deduplicated). Email/WhatsApp delivery is queued from
-- these rows by the app's notification worker.
CREATE OR REPLACE FUNCTION public.tt_notify(
  p_society_id uuid, p_user_id uuid, p_event text, p_title text, p_body text,
  p_link text, p_entity text, p_entity_id uuid, p_dedupe text
) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.notifications(society_id, user_id, event, title, body, link, entity, entity_id, dedupe_key)
  SELECT p_society_id, p_user_id, p_event, p_title, p_body, p_link, p_entity, p_entity_id, p_dedupe
  WHERE p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid()
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.tt_notify(uuid, uuid, text, text, text, text, text, uuid, text) FROM PUBLIC, anon, authenticated;

-- Fan-out for a booking event. Audience: resident (+ household if shared),
-- staff (bookings.view_all), assigned technician.
CREATE OR REPLACE FUNCTION public.tt_notify_booking(
  p_booking_id uuid, p_event text, p_title text, p_body text,
  p_resident boolean, p_staff boolean, p_technician boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  v_share boolean;
  v_key text := p_event || ':' || p_booking_id::text || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS');
  u uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF p_resident THEN
    SELECT share_bookings_with_household INTO v_share FROM public.society_settings WHERE society_id = b.society_id;
    FOR u IN
      SELECT m.user_id FROM public.society_members m WHERE m.id = b.resident_member_id AND m.status = 'active'
      UNION
      SELECT m.user_id FROM public.apartment_residents ar JOIN public.society_members m ON m.id = ar.member_id
      WHERE v_share AND ar.apartment_id = b.apartment_id AND ar.status = 'active' AND m.status = 'active'
    LOOP
      PERFORM public.tt_notify(b.society_id, u, p_event, p_title, p_body, '/app/requests/' || b.id, 'bookings', b.id, v_key);
    END LOOP;
  END IF;
  IF p_staff THEN
    FOR u IN SELECT public.tt_users_with_permission(b.society_id, 'bookings.view_all') LOOP
      PERFORM public.tt_notify(b.society_id, u, p_event, p_title, p_body, '/admin/bookings/' || b.id, 'bookings', b.id, v_key);
    END LOOP;
  END IF;
  IF p_technician AND b.technician_id IS NOT NULL THEN
    SELECT m.user_id INTO u FROM public.technicians t JOIN public.society_members m ON m.id = t.member_id WHERE t.id = b.technician_id;
    PERFORM public.tt_notify(b.society_id, u, p_event, p_title, p_body, '/technician/jobs/' || b.id, 'bookings', b.id, v_key);
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.tt_notify_booking(uuid, text, text, text, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_booking_history(
  p_booking public.bookings, p_from public.booking_status, p_event text, p_note text, p_resident_visible boolean DEFAULT true
) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.booking_status_history(society_id, booking_id, from_status, to_status, event, note, resident_visible, actor_id)
  VALUES (p_booking.society_id, p_booking.id, p_from, p_booking.status, p_event, nullif(trim(p_note), ''), p_resident_visible, auth.uid());
$$;
REVOKE ALL ON FUNCTION public.tt_booking_history(public.bookings, public.booking_status, text, text, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_status_label(p public.booking_status)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p
    WHEN 'submitted' THEN 'Submitted' WHEN 'received' THEN 'Received' WHEN 'assigned' THEN 'Technician assigned'
    WHEN 'confirmed' THEN 'Visit confirmed' WHEN 'on_the_way' THEN 'Technician on the way' WHEN 'arrived' THEN 'Technician arrived'
    WHEN 'in_progress' THEN 'Work in progress' WHEN 'awaiting_approval' THEN 'Estimate awaiting approval'
    WHEN 'work_completed' THEN 'Work completed' WHEN 'closed' THEN 'Closed' WHEN 'cancelled' THEN 'Cancelled' END;
$$;

-- Active price for a category/subcategory: most specific rule wins.
CREATE OR REPLACE FUNCTION public.tt_price_for(p_category_id uuid, p_subcategory_id uuid)
RETURNS TABLE (pricing_type public.pricing_type, amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT sp.pricing_type, sp.amount FROM public.service_pricing sp
  WHERE sp.is_active AND (sp.subcategory_id = p_subcategory_id OR sp.category_id = p_category_id)
  ORDER BY (sp.subcategory_id IS NOT NULL) DESC
  LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.tt_price_for(uuid, uuid) TO authenticated;

-- Converts a local date + time in the society's timezone to timestamptz.
CREATE OR REPLACE FUNCTION public.tt_local_ts(p_society_id uuid, p_date date, p_time time)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (p_date + p_time) AT TIME ZONE (SELECT timezone FROM public.societies WHERE id = p_society_id);
$$;
GRANT EXECUTE ON FUNCTION public.tt_local_ts(uuid, date, time) TO authenticated;

-- Validates a requested visit slot against society rules. Raises on failure.
CREATE OR REPLACE FUNCTION public.tt_check_slot(p_society_id uuid, p_date date, p_slot time, p_exclude_booking uuid DEFAULT NULL)
RETURNS tstzrange LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.society_settings%ROWTYPE;
  v_tz text;
  v_today date;
  v_start timestamptz;
  v_end timestamptz;
  v_taken integer;
BEGIN
  SELECT * INTO s FROM public.society_settings WHERE society_id = p_society_id;
  SELECT timezone INTO v_tz FROM public.societies WHERE id = p_society_id;
  v_today := (now() AT TIME ZONE v_tz)::date;
  IF p_date IS NULL OR p_slot IS NULL THEN RAISE EXCEPTION 'Choose a date and time for the visit.' USING ERRCODE = 'P0001'; END IF;
  IF p_date < v_today OR p_date > v_today + s.booking_horizon_days THEN
    RAISE EXCEPTION 'Choose a date within the next % days.', s.booking_horizon_days USING ERRCODE = 'P0001';
  END IF;
  IF NOT (extract(isodow FROM p_date)::smallint = ANY (s.working_days)) THEN
    RAISE EXCEPTION 'The society office does not schedule visits on that day.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.society_holidays h WHERE h.society_id = p_society_id AND h.holiday_on = p_date) THEN
    RAISE EXCEPTION 'That day is a society holiday. Please choose another day.' USING ERRCODE = 'P0001';
  END IF;
  IF p_slot < s.work_start OR p_slot + make_interval(mins => s.slot_minutes) > s.work_end
     OR (extract(epoch FROM (p_slot - s.work_start))::integer / 60) % s.slot_minutes <> 0 THEN
    RAISE EXCEPTION 'That time slot is not available.' USING ERRCODE = 'P0001';
  END IF;
  v_start := (p_date + p_slot) AT TIME ZONE v_tz;
  v_end := v_start + make_interval(mins => s.slot_minutes);
  IF v_start <= now() THEN RAISE EXCEPTION 'That time has already passed. Please choose a later slot.' USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO v_taken FROM public.bookings b
  WHERE b.society_id = p_society_id AND b.preferred_start = v_start AND b.status <> 'cancelled' AND b.priority <> 'emergency'
    AND b.id IS DISTINCT FROM p_exclude_booking;
  IF v_taken >= s.max_bookings_per_slot THEN
    RAISE EXCEPTION 'That slot is fully booked. Please choose another time.' USING ERRCODE = 'P0001';
  END IF;
  RETURN tstzrange(v_start, v_end, '[)');
END $$;
REVOKE ALL ON FUNCTION public.tt_check_slot(uuid, date, time, uuid) FROM PUBLIC, anon, authenticated;

-- Slot availability for the booking calendar (counts only, no booking details).
CREATE OR REPLACE FUNCTION public.booking_slots(p_society_id uuid, p_from date, p_days integer DEFAULT 14)
RETURNS TABLE (day date, slot time, available boolean, reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.society_settings%ROWTYPE;
  v_tz text;
  v_today date;
  d date;
  t time;
  v_start timestamptz;
  v_taken integer;
BEGIN
  IF NOT public.is_society_member(p_society_id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.society_settings WHERE society_id = p_society_id;
  SELECT timezone INTO v_tz FROM public.societies WHERE id = p_society_id;
  v_today := (now() AT TIME ZONE v_tz)::date;
  FOR d IN SELECT generate_series(greatest(p_from, v_today), least(p_from + least(p_days, 31) - 1, v_today + s.booking_horizon_days), interval '1 day')::date LOOP
    IF NOT (extract(isodow FROM d)::smallint = ANY (s.working_days)) THEN
      day := d; slot := NULL; available := false; reason := 'closed'; RETURN NEXT; CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM public.society_holidays h WHERE h.society_id = p_society_id AND h.holiday_on = d) THEN
      day := d; slot := NULL; available := false; reason := 'holiday'; RETURN NEXT; CONTINUE;
    END IF;
    t := s.work_start;
    WHILE t + make_interval(mins => s.slot_minutes) <= s.work_end LOOP
      v_start := (d + t) AT TIME ZONE v_tz;
      SELECT count(*) INTO v_taken FROM public.bookings b
      WHERE b.society_id = p_society_id AND b.preferred_start = v_start AND b.status <> 'cancelled' AND b.priority <> 'emergency';
      day := d; slot := t;
      available := v_start > now() AND v_taken < s.max_bookings_per_slot;
      reason := CASE WHEN v_start <= now() THEN 'past' WHEN v_taken >= s.max_bookings_per_slot THEN 'full' END;
      RETURN NEXT;
      t := t + make_interval(mins => s.slot_minutes);
      EXIT WHEN t = '00:00'::time; -- wrapped past midnight
    END LOOP;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.booking_slots(uuid, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_slots(uuid, date, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- Create
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_booking(
  p_society_id uuid,
  p_apartment_id uuid,
  p_category_id uuid,
  p_subcategory_id uuid,
  p_description text,
  p_priority public.booking_priority DEFAULT 'normal',
  p_date date DEFAULT NULL,
  p_slot time DEFAULT NULL,
  p_for_member_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := public.current_member_id(p_society_id);
  v_staff boolean := public.has_permission(p_society_id, 'bookings.create_for_others');
  v_for uuid;
  v_source public.booking_source;
  c public.service_categories%ROWTYPE;
  s public.society_settings%ROWTYPE;
  v_range tstzrange;
  v_price record;
  v_ref text;
  b public.bookings%ROWTYPE;
  v_dup text;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;

  -- Who the booking is for.
  IF p_for_member_id IS NULL OR p_for_member_id = v_me THEN
    IF NOT public.has_permission(p_society_id, 'bookings.create') OR NOT (p_apartment_id IN (SELECT public.my_apartment_ids(p_society_id))) THEN
      RAISE EXCEPTION 'You can only raise requests for your own flat.' USING ERRCODE = '42501';
    END IF;
    v_for := v_me; v_source := 'resident';
  ELSE
    IF NOT v_staff THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.apartment_residents ar WHERE ar.apartment_id = p_apartment_id AND ar.member_id = p_for_member_id AND ar.status = 'active') THEN
      RAISE EXCEPTION 'That resident does not live in the selected flat.' USING ERRCODE = 'P0001';
    END IF;
    v_for := p_for_member_id;
    v_source := CASE WHEN public.has_permission(p_society_id, 'society.manage') THEN 'admin' ELSE 'helpdesk' END;
  END IF;

  SELECT * INTO c FROM public.service_categories WHERE id = p_category_id AND society_id = p_society_id AND is_active AND deleted_at IS NULL;
  IF NOT FOUND OR (NOT c.resident_visible AND NOT v_staff) THEN
    RAISE EXCEPTION 'That service is not available.' USING ERRCODE = 'P0001';
  END IF;
  IF p_subcategory_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.service_subcategories WHERE id = p_subcategory_id AND category_id = c.id AND is_active AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Choose an issue type from the list.' USING ERRCODE = 'P0001';
  END IF;
  IF length(trim(coalesce(p_description, ''))) < 5 THEN
    RAISE EXCEPTION 'Describe the problem in a few words (at least 5 characters).' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO s FROM public.society_settings WHERE society_id = p_society_id;
  IF p_priority = 'emergency' THEN
    IF NOT (s.emergency_enabled AND c.allow_emergency) THEN
      RAISE EXCEPTION 'Emergency requests are not available for this service.' USING ERRCODE = 'P0001';
    END IF;
    v_range := tstzrange(now(), now() + make_interval(mins => c.estimated_duration_minutes), '[)');
  ELSE
    IF p_priority = 'urgent' AND NOT c.allow_urgent THEN
      RAISE EXCEPTION 'Urgent requests are not available for this service.' USING ERRCODE = 'P0001';
    END IF;
    v_range := public.tt_check_slot(p_society_id, p_date, p_slot);
  END IF;

  -- Double-submit guard: same flat, same issue, still open, raised in the last 10 minutes.
  SELECT reference INTO v_dup FROM public.bookings
  WHERE apartment_id = p_apartment_id AND category_id = c.id AND subcategory_id IS NOT DISTINCT FROM p_subcategory_id
    AND status NOT IN ('closed', 'cancelled') AND created_at > now() - interval '10 minutes'
  LIMIT 1;
  IF v_dup IS NOT NULL THEN
    RAISE EXCEPTION 'You already raised this request a moment ago (%).', v_dup USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_price FROM public.tt_price_for(c.id, p_subcategory_id);
  v_ref := public.tt_next_reference(p_society_id, 'booking');

  INSERT INTO public.bookings(society_id, reference, apartment_id, resident_member_id, source, category_id, subcategory_id,
    description, priority, status, preferred_start, preferred_end, pricing_type, base_amount, created_by, updated_by)
  VALUES (p_society_id, v_ref, p_apartment_id, v_for, v_source, c.id, p_subcategory_id,
    trim(p_description), p_priority, 'submitted', lower(v_range), upper(v_range),
    coalesce(v_price.pricing_type, 'quotation'), coalesce(v_price.amount, 0), auth.uid(), auth.uid())
  RETURNING * INTO b;

  PERFORM public.tt_booking_history(b, NULL, 'created',
    CASE v_source WHEN 'resident' THEN NULL ELSE 'Raised by the society office on your behalf' END);
  PERFORM public.tt_notify_booking(b.id, 'booking.created',
    CASE WHEN p_priority = 'emergency' THEN 'EMERGENCY · ' ELSE '' END || c.name || ' request ' || v_ref,
    trim(p_description), v_source <> 'resident', true, false);
  PERFORM public.tt_audit(p_society_id, 'booking.created', 'bookings', b.id,
    jsonb_build_object('reference', v_ref, 'priority', p_priority, 'source', v_source));

  RETURN jsonb_build_object('id', b.id, 'reference', v_ref);
END $$;
REVOKE ALL ON FUNCTION public.create_booking(uuid, uuid, uuid, uuid, text, public.booking_priority, date, time, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_booking(uuid, uuid, uuid, uuid, text, public.booking_priority, date, time, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Assignment (hybrid: office assigns, technician accepts or declines)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_booking(
  p_booking_id uuid, p_technician_id uuid, p_start timestamptz, p_end timestamptz, p_instructions text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  t public.technicians%ROWTYPE;
  v_from public.booking_status;
  v_tz text;
  v_assignment uuid;
  v_prev uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT public.has_permission(b.society_id, 'bookings.assign') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status NOT IN ('submitted', 'received', 'assigned', 'confirmed') THEN
    RAISE EXCEPTION 'This request can no longer be (re)assigned — it is %.', lower(public.tt_status_label(b.status)) USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO t FROM public.technicians WHERE id = p_technician_id AND society_id = b.society_id AND is_active AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active technician from this society.' USING ERRCODE = 'P0001'; END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start THEN RAISE EXCEPTION 'Choose a valid visit time.' USING ERRCODE = 'P0001'; END IF;
  IF p_end < now() THEN RAISE EXCEPTION 'The visit time is in the past.' USING ERRCODE = 'P0001'; END IF;
  SELECT timezone INTO v_tz FROM public.societies WHERE id = b.society_id;
  IF EXISTS (SELECT 1 FROM public.technician_leaves l WHERE l.technician_id = t.id
             AND (p_start AT TIME ZONE v_tz)::date BETWEEN l.starts_on AND l.ends_on) THEN
    RAISE EXCEPTION '% is on leave that day.', t.full_name USING ERRCODE = 'P0001';
  END IF;

  -- Release any current assignment first.
  UPDATE public.booking_assignments SET status = 'cancelled', updated_by = auth.uid()
  WHERE booking_id = b.id AND status IN ('pending', 'accepted')
  RETURNING technician_id INTO v_prev;

  BEGIN
    INSERT INTO public.booking_assignments(society_id, booking_id, technician_id, status, slot, instructions, assigned_by, created_by)
    VALUES (b.society_id, b.id, t.id, 'pending', tstzrange(p_start, p_end, '[)'), nullif(trim(p_instructions), ''), auth.uid(), auth.uid())
    RETURNING id INTO v_assignment;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION '% already has a job at that time.', t.full_name USING ERRCODE = 'P0001';
  END;

  v_from := b.status;
  UPDATE public.bookings SET status = 'assigned', technician_id = t.id, scheduled_start = p_start, scheduled_end = p_end, updated_by = auth.uid()
  WHERE id = b.id RETURNING * INTO b;
  PERFORM public.tt_booking_history(b, v_from, CASE WHEN v_prev IS NULL THEN 'assigned' ELSE 'reassigned' END,
    t.full_name || ' · ' || to_char(p_start AT TIME ZONE v_tz, 'Dy DD Mon, HH12:MI AM'));
  PERFORM public.tt_notify_booking(b.id, 'booking.assigned', 'New job ' || b.reference,
    'Visit ' || to_char(p_start AT TIME ZONE v_tz, 'Dy DD Mon, HH12:MI AM') || '. Please accept or decline.', false, false, true);
  PERFORM public.tt_notify_booking(b.id, 'booking.assigned', b.reference || ': technician assigned',
    t.full_name || ' will visit on ' || to_char(p_start AT TIME ZONE v_tz, 'Dy DD Mon, HH12:MI AM') || '.', true, false, false);
  PERFORM public.tt_audit(b.society_id, 'booking.assigned', 'bookings', b.id,
    jsonb_build_object('technician_id', t.id, 'previous_technician_id', v_prev, 'start', p_start, 'end', p_end));
  RETURN v_assignment;
END $$;
REVOKE ALL ON FUNCTION public.assign_booking(uuid, uuid, timestamptz, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_booking(uuid, uuid, timestamptz, timestamptz, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.respond_assignment(p_booking_id uuid, p_accept boolean, p_reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  a public.booking_assignments%ROWTYPE;
  v_from public.booking_status;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO a FROM public.booking_assignments
  WHERE booking_id = b.id AND status = 'pending' AND technician_id = public.current_technician_id(b.society_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'There is no pending assignment for you on this job.' USING ERRCODE = 'P0001'; END IF;
  v_from := b.status;
  IF p_accept THEN
    UPDATE public.booking_assignments SET status = 'accepted', responded_at = now(), updated_by = auth.uid() WHERE id = a.id;
    UPDATE public.bookings SET status = 'confirmed', updated_by = auth.uid() WHERE id = b.id RETURNING * INTO b;
    PERFORM public.tt_booking_history(b, v_from, 'accepted', NULL);
    PERFORM public.tt_notify_booking(b.id, 'booking.confirmed', b.reference || ': visit confirmed', 'Your technician has confirmed the visit.', true, true, false);
  ELSE
    IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Tell the office why you are declining.' USING ERRCODE = 'P0001'; END IF;
    UPDATE public.booking_assignments SET status = 'rejected', rejection_reason = trim(p_reason), responded_at = now(), updated_by = auth.uid() WHERE id = a.id;
    UPDATE public.bookings SET status = 'received', technician_id = NULL, scheduled_start = NULL, scheduled_end = NULL, updated_by = auth.uid()
    WHERE id = b.id RETURNING * INTO b;
    PERFORM public.tt_booking_history(b, v_from, 'declined', trim(p_reason), false);
    PERFORM public.tt_notify_booking(b.id, 'booking.declined', b.reference || ': technician declined', trim(p_reason), false, true, false);
  END IF;
  PERFORM public.tt_audit(b.society_id, CASE WHEN p_accept THEN 'assignment.accepted' ELSE 'assignment.declined' END, 'bookings', b.id,
    jsonb_build_object('assignment_id', a.id, 'reason', p_reason));
END $$;
REVOKE ALL ON FUNCTION public.respond_assignment(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_assignment(uuid, boolean, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Status transitions
-- ---------------------------------------------------------------------------
-- Allowed moves and who may make them:
--   submitted   -> received                      office (bookings.manage)
--   assigned    -> confirmed                     office (on the technician's behalf)
--   confirmed   -> on_the_way | arrived          technician, office
--   on_the_way  -> arrived                       technician, office
--   arrived     -> in_progress                   technician, office
--   in_progress -> work_completed                technician, office
--   work_completed -> closed                     resident (confirms), office
--   work_completed -> in_progress                resident (not fixed), office
--   submitted..confirmed -> cancelled            resident (before cutoff), office
--   on_the_way..in_progress -> cancelled         office only
-- awaiting_approval is entered/left through the estimate RPCs.
CREATE OR REPLACE FUNCTION public.transition_booking(p_booking_id uuid, p_to public.booking_status, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  v_from public.booking_status;
  v_office boolean;
  v_tech boolean;
  v_res boolean;
  v_ok boolean := false;
  v_cutoff integer;
  v_when timestamptz;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_view_booking(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_from := b.status;
  v_office := public.has_permission(b.society_id, 'bookings.manage');
  v_tech := b.technician_id IS NOT NULL AND b.technician_id = public.current_technician_id(b.society_id)
            AND EXISTS (SELECT 1 FROM public.booking_assignments a WHERE a.booking_id = b.id AND a.technician_id = b.technician_id AND a.status = 'accepted');
  v_res := public.is_booking_resident(b.id);

  IF v_from = p_to THEN RETURN; END IF;

  v_ok := CASE
    WHEN v_from = 'submitted' AND p_to = 'received' THEN v_office
    WHEN v_from = 'assigned' AND p_to = 'confirmed' THEN v_office
    WHEN v_from = 'confirmed' AND p_to IN ('on_the_way', 'arrived') THEN v_tech OR v_office
    WHEN v_from = 'on_the_way' AND p_to = 'arrived' THEN v_tech OR v_office
    WHEN v_from = 'arrived' AND p_to = 'in_progress' THEN v_tech OR v_office
    WHEN v_from = 'in_progress' AND p_to = 'work_completed' THEN v_tech OR v_office
    WHEN v_from = 'work_completed' AND p_to IN ('closed', 'in_progress') THEN v_res OR v_office
    WHEN p_to = 'cancelled' AND v_from IN ('submitted', 'received', 'assigned', 'confirmed') THEN v_res OR v_office
    WHEN p_to = 'cancelled' AND v_from IN ('on_the_way', 'arrived', 'in_progress', 'awaiting_approval') THEN v_office
    ELSE false
  END;
  IF NOT v_ok THEN
    IF v_office OR v_tech OR v_res THEN
      RAISE EXCEPTION 'A request that is "%" cannot move to "%".', public.tt_status_label(v_from), public.tt_status_label(p_to) USING ERRCODE = 'P0001';
    END IF;
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;

  IF p_to = 'cancelled' THEN
    IF length(trim(coalesce(p_note, ''))) < 3 THEN RAISE EXCEPTION 'Please give a reason for cancelling.' USING ERRCODE = 'P0001'; END IF;
    IF NOT v_office THEN
      SELECT cancel_cutoff_hours INTO v_cutoff FROM public.society_settings WHERE society_id = b.society_id;
      v_when := coalesce(b.scheduled_start, b.preferred_start);
      IF b.priority <> 'emergency' AND v_when IS NOT NULL AND v_when - make_interval(hours => v_cutoff) < now() THEN
        RAISE EXCEPTION 'It is too close to the visit to cancel online. Please call the society office.' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    UPDATE public.booking_assignments SET status = 'cancelled', updated_by = auth.uid() WHERE booking_id = b.id AND status IN ('pending', 'accepted');
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now(), cancel_reason = trim(p_note), updated_by = auth.uid()
    WHERE id = b.id RETURNING * INTO b;
  ELSIF p_to = 'work_completed' THEN
    UPDATE public.bookings SET status = p_to, completed_at = now(), updated_by = auth.uid() WHERE id = b.id RETURNING * INTO b;
  ELSIF p_to = 'closed' THEN
    UPDATE public.booking_assignments SET status = 'completed', updated_by = auth.uid() WHERE booking_id = b.id AND status = 'accepted';
    UPDATE public.bookings SET status = p_to, closed_at = now(), updated_by = auth.uid() WHERE id = b.id RETURNING * INTO b;
  ELSE
    UPDATE public.bookings SET status = p_to, updated_by = auth.uid() WHERE id = b.id RETURNING * INTO b;
  END IF;

  PERFORM public.tt_booking_history(b, v_from,
    CASE WHEN v_from = 'work_completed' AND p_to = 'in_progress' THEN 'reopened' ELSE 'status_change' END, p_note);
  PERFORM public.tt_notify_booking(b.id, 'booking.' || p_to::text, b.reference || ': ' || public.tt_status_label(p_to),
    coalesce(nullif(trim(p_note), ''), public.tt_status_label(p_to)),
    true,                                                               -- resident / household
    v_res OR p_to IN ('cancelled', 'work_completed', 'closed'),            -- office
    p_to IN ('cancelled', 'closed', 'in_progress'));                        -- technician (self is skipped)
  PERFORM public.tt_audit(b.society_id, 'booking.status_changed', 'bookings', b.id, jsonb_build_object('from', v_from, 'to', p_to, 'note', p_note));
END $$;
REVOKE ALL ON FUNCTION public.transition_booking(uuid, public.booking_status, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transition_booking(uuid, public.booking_status, text) TO authenticated;

-- Resident (before cutoff) or office moves the preferred visit time. A live
-- assignment is released, so the office reschedules the technician.
CREATE OR REPLACE FUNCTION public.reschedule_booking(p_booking_id uuid, p_date date, p_slot time, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  v_from public.booking_status;
  v_office boolean;
  v_cutoff integer;
  v_when timestamptz;
  v_range tstzrange;
  v_tz text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_view_booking(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_office := public.has_permission(b.society_id, 'bookings.manage');
  IF NOT v_office AND NOT public.is_booking_resident(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status NOT IN ('submitted', 'received', 'assigned', 'confirmed') OR b.priority = 'emergency' THEN
    RAISE EXCEPTION 'This request can no longer be rescheduled.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_office THEN
    SELECT reschedule_cutoff_hours INTO v_cutoff FROM public.society_settings WHERE society_id = b.society_id;
    v_when := coalesce(b.scheduled_start, b.preferred_start);
    IF v_when IS NOT NULL AND v_when - make_interval(hours => v_cutoff) < now() THEN
      RAISE EXCEPTION 'It is too close to the visit to reschedule online. Please call the society office.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  v_range := public.tt_check_slot(b.society_id, p_date, p_slot, b.id);
  v_from := b.status;
  UPDATE public.booking_assignments SET status = 'cancelled', updated_by = auth.uid() WHERE booking_id = b.id AND status IN ('pending', 'accepted');
  UPDATE public.bookings SET preferred_start = lower(v_range), preferred_end = upper(v_range),
    status = CASE WHEN status IN ('assigned', 'confirmed') THEN 'received' ELSE status END,
    technician_id = CASE WHEN status IN ('assigned', 'confirmed') THEN NULL ELSE technician_id END,
    scheduled_start = NULL, scheduled_end = NULL, updated_by = auth.uid()
  WHERE id = b.id RETURNING * INTO b;
  SELECT timezone INTO v_tz FROM public.societies WHERE id = b.society_id;
  PERFORM public.tt_booking_history(b, v_from, 'rescheduled',
    'New time: ' || to_char(lower(v_range) AT TIME ZONE v_tz, 'Dy DD Mon, HH12:MI AM') || coalesce(' · ' || nullif(trim(p_note), ''), ''));
  PERFORM public.tt_notify_booking(b.id, 'booking.rescheduled', b.reference || ': rescheduled',
    'New time: ' || to_char(lower(v_range) AT TIME ZONE v_tz, 'Dy DD Mon, HH12:MI AM'), v_office, true, false);
  PERFORM public.tt_audit(b.society_id, 'booking.rescheduled', 'bookings', b.id, jsonb_build_object('start', lower(v_range)));
END $$;
REVOKE ALL ON FUNCTION public.reschedule_booking(uuid, date, time, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reschedule_booking(uuid, date, time, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Notes & attachments
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_internal_note(p_booking_id uuid, p_body text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_soc uuid; v_id uuid;
BEGIN
  SELECT society_id INTO v_soc FROM public.bookings WHERE id = p_booking_id;
  IF v_soc IS NULL OR NOT public.has_permission(v_soc, 'notes.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(p_body, ''))) < 1 THEN RAISE EXCEPTION 'Write a note first.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.booking_internal_notes(society_id, booking_id, body, created_by) VALUES (v_soc, p_booking_id, trim(p_body), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.add_internal_note(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_internal_note(uuid, text) TO authenticated;

-- Registers files the caller already uploaded to booking-media under
-- <society>/<booking>/<file>. Size and type are read from storage, not the client.
CREATE OR REPLACE FUNCTION public.add_booking_attachments(p_booking_id uuid, p_kind public.attachment_kind, p_paths text[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, storage AS $$
DECLARE
  b public.bookings%ROWTYPE;
  v_path text;
  o record;
  v_count integer := 0;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT (public.is_booking_resident(b.id) OR public.is_booking_technician(b.id) OR public.has_permission(b.society_id, 'bookings.manage')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF b.status IN ('closed', 'cancelled') THEN RAISE EXCEPTION 'This request is closed.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(array_length(p_paths, 1), 0) > 10 THEN RAISE EXCEPTION 'Attach up to 10 photos at a time.' USING ERRCODE = 'P0001'; END IF;
  FOREACH v_path IN ARRAY coalesce(p_paths, '{}') LOOP
    IF split_part(v_path, '/', 1) <> b.society_id::text OR split_part(v_path, '/', 2) <> b.id::text THEN
      RAISE EXCEPTION 'Invalid file path.' USING ERRCODE = 'P0001';
    END IF;
    SELECT * INTO o FROM storage.objects so WHERE so.bucket_id = 'booking-media' AND so.name = v_path
      AND coalesce(so.owner_id, so.owner::text) = auth.uid()::text;
    IF NOT FOUND THEN RAISE EXCEPTION 'Upload not found.' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO public.booking_attachments(society_id, booking_id, kind, storage_path, mime_type, size_bytes, uploaded_by)
    VALUES (b.society_id, b.id, p_kind, v_path, coalesce(o.metadata->>'mimetype', 'image/jpeg'), coalesce((o.metadata->>'size')::integer, 1), auth.uid())
    ON CONFLICT (storage_path) DO NOTHING;
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.add_booking_attachments(uuid, public.attachment_kind, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_booking_attachments(uuid, public.attachment_kind, text[]) TO authenticated;

-- ---------------------------------------------------------------------------
-- Assignment suggestions
-- ---------------------------------------------------------------------------
-- Ranks active technicians for a booking and a proposed slot: skill match,
-- leave, overlapping jobs, working hours, availability status and load that day.
CREATE OR REPLACE FUNCTION public.suggest_technicians(p_booking_id uuid, p_start timestamptz, p_end timestamptz)
RETURNS TABLE (
  technician_id uuid, full_name text, score integer, has_skill boolean, on_leave boolean,
  conflict boolean, outside_hours boolean, availability public.availability_status, jobs_that_day integer, max_jobs integer
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  v_tz text;
  v_day date;
  v_dow integer;
  v_t1 time;
  v_t2 time;
  s public.society_settings%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT public.has_permission(b.society_id, 'bookings.assign') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT timezone INTO v_tz FROM public.societies WHERE id = b.society_id;
  SELECT * INTO s FROM public.society_settings WHERE society_id = b.society_id;
  v_day := (p_start AT TIME ZONE v_tz)::date;
  v_dow := extract(isodow FROM v_day);
  v_t1 := (p_start AT TIME ZONE v_tz)::time;
  v_t2 := (p_end AT TIME ZONE v_tz)::time;
  RETURN QUERY
  WITH base AS (
    SELECT t.id, t.full_name, t.availability AS avail, t.max_jobs_per_day,
      EXISTS (SELECT 1 FROM public.technician_skills k WHERE k.technician_id = t.id AND k.category_id = b.category_id) AS skill,
      EXISTS (SELECT 1 FROM public.technician_leaves l WHERE l.technician_id = t.id AND v_day BETWEEN l.starts_on AND l.ends_on) AS leave,
      EXISTS (SELECT 1 FROM public.booking_assignments a WHERE a.technician_id = t.id AND a.status IN ('pending', 'accepted')
              AND a.booking_id <> b.id AND a.slot && tstzrange(p_start, p_end, '[)')) AS clash,
      CASE
        WHEN EXISTS (SELECT 1 FROM public.technician_availability w WHERE w.technician_id = t.id) THEN
          NOT EXISTS (SELECT 1 FROM public.technician_availability w WHERE w.technician_id = t.id AND w.day_of_week = v_dow
                      AND w.start_time <= v_t1 AND w.end_time >= v_t2)
        ELSE NOT (v_dow = ANY (s.working_days) AND s.work_start <= v_t1 AND s.work_end >= v_t2)
      END AS outside,
      (SELECT count(*)::integer FROM public.booking_assignments a WHERE a.technician_id = t.id AND a.status IN ('pending', 'accepted', 'completed')
              AND (lower(a.slot) AT TIME ZONE v_tz)::date = v_day AND a.booking_id <> b.id) AS load
    FROM public.technicians t
    WHERE t.society_id = b.society_id AND t.is_active AND t.deleted_at IS NULL
  )
  SELECT base.id, base.full_name,
    (CASE WHEN skill THEN 50 ELSE 0 END)
    - (CASE WHEN leave THEN 100 ELSE 0 END)
    - (CASE WHEN clash THEN 100 ELSE 0 END)
    - (CASE WHEN outside THEN 20 ELSE 0 END)
    - (CASE avail WHEN 'available' THEN 0 WHEN 'busy' THEN 15 ELSE 40 END)
    - (CASE WHEN load >= max_jobs_per_day THEN 30 ELSE load * 3 END)
    + (CASE WHEN b.technician_id = base.id THEN 5 ELSE 0 END),
    skill, leave, clash, outside, avail, load, max_jobs_per_day
  FROM base
  ORDER BY 3 DESC, base.full_name;
END $$;
REVOKE ALL ON FUNCTION public.suggest_technicians(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.suggest_technicians(uuid, timestamptz, timestamptz) TO authenticated;
