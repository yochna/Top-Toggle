-- Our team approves or rejects a request. The system picks the Pro.
--
--   request -> are there Pros approved for this society who can take it?
--   -> our team approves or rejects -> on approval the best eligible Pro is
--   given the job in the same step -> the customer pays the visit charge ...
--
-- Nothing about payment, codes, estimates, cancelling or rating changes.
-- assign_booking keeps all its checks and still does the work, but a browser can
-- no longer call it: nobody on our team picks a Pro by hand.

CREATE FUNCTION public.tt_patch(p_fn regproc, VARIADIC p_pairs text[]) RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v text := pg_get_functiondef(p_fn); i integer;
BEGIN
  FOR i IN 1 .. cardinality(p_pairs) BY 2 LOOP
    IF position(p_pairs[i] IN v) = 0 THEN RAISE EXCEPTION '% does not contain: %', p_fn, p_pairs[i]; END IF;
    v := replace(v, p_pairs[i], p_pairs[i + 1]);
  END LOOP;
  EXECUTE v;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Who can take a booking, best first
-- ---------------------------------------------------------------------------
-- Every rule is one we already had: active account, on duty, offers the service,
-- serves the address, approved by the booking's society (any participating
-- society when the address isn't in one) with every required check and the photo
-- ID passed, free at that time including travel, not on leave, not the customer,
-- and hasn't had this booking before.
-- The order is the one our team's screen called "Best match": fewest jobs in
-- hand, then nearest, then best rated. Then whoever has waited longest for a job.
CREATE FUNCTION public.tt_eligible_pros(p_booking_id uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p.id
  FROM public.bookings b JOIN public.service_categories c ON c.id = b.category_id
  CROSS JOIN public.pros p
  CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE o.status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval')) AS active, max(o.claimed_at) AS last_job
                      FROM public.bookings o WHERE o.pro_id = p.id) w
  WHERE b.id = p_booking_id AND p.user_id <> b.customer_id AND p.id IS DISTINCT FROM b.pro_id
    AND public.tt_pro_covers(p, b.category_id, b.pincode, b.lat, b.lng, b.society_id)
    AND public.tt_pro_free(p.id, CASE WHEN b.priority = 'emergency' AND b.status = 'open' THEN now() ELSE b.preferred_start END, c.estimated_duration_minutes, b.id)
    AND NOT EXISTS (SELECT 1 FROM public.booking_pro_exclusions x WHERE x.booking_id = b.id AND x.pro_id = p.id)
  ORDER BY w.active, public.tt_distance_km(b.lat, b.lng, p.base_lat, p.base_lng) NULLS LAST, p.rating_avg DESC NULLS LAST, w.last_job NULLS FIRST, p.id;
$$;

-- Nobody can take it. The customer is told plainly that nothing is confirmed,
-- once for each time they asked for.
CREATE FUNCTION public.tt_no_pro(p_booking_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_who text; v_when text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF b.status <> 'open' THEN RETURN; END IF;
  SELECT 'No Pro approved for ' || name INTO v_who FROM public.society WHERE id = b.society_id;
  v_who := coalesce(v_who, 'No society-approved Pro');
  v_when := CASE WHEN b.priority = 'emergency' THEN 'right now' ELSE 'for ' || public.tt_fmt_when(b.preferred_start) END;
  IF (SELECT event FROM public.booking_status_history WHERE booking_id = b.id AND customer_visible ORDER BY id DESC LIMIT 1) IS DISTINCT FROM 'no_pro' THEN
    PERFORM public.tt_booking_history(b, b.status, 'no_pro', v_who || ' is free ' || v_when || ' yet. Your booking is not confirmed.');
  END IF;
  PERFORM public.tt_notify(b.customer_id, 'booking.no_pro', b.reference || ': no Pro is free yet',
    v_who || ' is free ' || v_when || ' yet, so your booking is not confirmed.' || CASE WHEN b.visit_payment_status = 'paid' THEN ' Your visit charge stays paid.' WHEN b.visit_payment_status = 'checking' THEN ' We are still checking your payment.' ELSE ' You have not been charged.' END || ' You can wait, choose another time or cancel free.',
    '/app/jobs/' || b.id, 'bookings', b.id, 'booking.no_pro:' || b.id || ':' || extract(epoch FROM b.preferred_start)::bigint);
END $$;

-- For the screens: can anybody take this booking as things stand? The customer
-- gets yes or no. Our team also gets how many.
CREATE FUNCTION public.booking_outlook(p_booking_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_staff boolean := public.has_permission('bookings.view_all'); n integer;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF b.id IS NULL OR NOT (v_staff OR b.customer_id = auth.uid()) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status NOT IN ('open', 'assigned') THEN RETURN NULL; END IF;
  SELECT count(*) INTO n FROM public.tt_eligible_pros(b.id);
  RETURN jsonb_build_object('ready', n > 0) || CASE WHEN v_staff AND b.customer_id <> auth.uid() THEN jsonb_build_object('eligible', n) ELSE '{}' END;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Approving, and changing the Pro
-- ---------------------------------------------------------------------------
-- Gives the booking to the first Pro in the list who can still take it. Each one
-- is locked and checked again before they get it, so two approvals at the same
-- moment can never give one Pro two visits or one visit two Pros. NULL: nobody.
CREATE FUNCTION public.tt_auto_assign(p_booking_id uuid, p_note text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_status public.booking_status; v_now public.booking_status; x uuid; v_gone boolean := false;
BEGIN
  SELECT status INTO v_status FROM public.bookings WHERE id = p_booking_id;
  FOR x IN SELECT * FROM public.tt_eligible_pros(p_booking_id) LOOP
    -- A refusal undoes this block, and with it the locks, before the next Pro.
    BEGIN
      -- Same lock order as everywhere else: the Pro first.
      PERFORM 1 FROM public.pros WHERE id = x FOR NO KEY UPDATE;
      SELECT status INTO v_now FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
      v_gone := v_now IS DISTINCT FROM v_status;
      IF v_gone OR NOT EXISTS (SELECT 1 FROM public.tt_eligible_pros(p_booking_id) e WHERE e = x) THEN RAISE EXCEPTION 'no longer possible' USING ERRCODE = 'P0001'; END IF;
      PERFORM public.assign_booking(p_booking_id, x, p_note);
      RETURN x;
    EXCEPTION WHEN raise_exception THEN
      EXIT WHEN v_gone;
    END;
  END LOOP;
  SELECT status INTO v_now FROM public.bookings WHERE id = p_booking_id;
  IF v_now IS DISTINCT FROM v_status THEN
    RAISE EXCEPTION 'This booking changed just now: it is "%". Refresh the page.', public.tt_status_label(v_now) USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$;

-- Our team says yes. The request is confirmed only if a Pro really got it;
-- otherwise it stays waiting, and the customer and our team are told why.
CREATE FUNCTION public.approve_booking(p_booking_id uuid, p_note text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_pro uuid; v_closed text;
BEGIN
  IF NOT public.has_permission('bookings.assign') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  -- One decision at a time for each booking.
  PERFORM pg_advisory_xact_lock(hashtextextended('tt_approve:' || p_booking_id::text, 0));
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  IF b.customer_id = auth.uid() THEN RAISE EXCEPTION 'This is your own job. Ask another team member to do this.' USING ERRCODE = 'P0001'; END IF;
  IF b.status <> 'open' THEN RAISE EXCEPTION 'This request is not waiting for approval any more: it is "%".', public.tt_status_label(b.status) USING ERRCODE = 'P0001'; END IF;
  IF length(coalesce(p_note, '')) > 500 THEN RAISE EXCEPTION 'Keep the note under 500 characters.' USING ERRCODE = 'P0001'; END IF;
  SELECT name INTO v_closed FROM public.society WHERE id = b.society_id AND NOT is_active;
  IF v_closed IS NOT NULL THEN
    RAISE EXCEPTION '% has closed. Decide first whether a Pro from another society may take this booking.', v_closed USING ERRCODE = 'P0001';
  END IF;
  IF b.priority <> 'emergency' AND b.preferred_end <= now() THEN
    RAISE EXCEPTION 'The requested time has passed. Agree a new time with the customer and change it first.' USING ERRCODE = 'P0001';
  END IF;
  v_pro := public.tt_auto_assign(b.id, p_note);
  IF v_pro IS NULL THEN
    PERFORM public.tt_no_pro(b.id);
    PERFORM public.tt_audit('booking.no_pro', 'bookings', b.id, jsonb_build_object('society_id', b.society_id));
    RETURN jsonb_build_object('assigned', false);
  END IF;
  RETURN jsonb_build_object('assigned', true, 'pro_id', v_pro, 'pro', (SELECT full_name FROM public.pros WHERE id = v_pro));
END $$;

-- The approved Pro can't come after all, and hasn't set off. The system finds
-- the next one. If there is nobody, nothing changes.
CREATE FUNCTION public.change_booking_pro(p_booking_id uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_old text; v_pro uuid; v_reason text := trim(coalesce(p_reason, ''));
BEGIN
  IF NOT public.has_permission('bookings.assign') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('tt_approve:' || p_booking_id::text, 0));
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  IF b.customer_id = auth.uid() THEN RAISE EXCEPTION 'This is your own job. Ask another team member to do this.' USING ERRCODE = 'P0001'; END IF;
  IF b.status <> 'assigned' THEN RAISE EXCEPTION 'The Pro can be changed only between approval and setting off. This job is "%".', public.tt_status_label(b.status) USING ERRCODE = 'P0001'; END IF;
  IF length(v_reason) < 5 THEN RAISE EXCEPTION 'Say why this Pro can''t do the job.' USING ERRCODE = 'P0001'; END IF;
  SELECT full_name INTO v_old FROM public.pros WHERE id = b.pro_id;
  v_pro := public.tt_auto_assign(b.id, NULL);
  IF v_pro IS NULL THEN RETURN jsonb_build_object('assigned', false); END IF;
  SELECT * INTO b FROM public.bookings WHERE id = b.id;
  PERFORM public.tt_booking_history(b, b.status, 'release_reason', 'Changed from ' || v_old || ': ' || v_reason, false);
  RETURN jsonb_build_object('assigned', true, 'pro_id', v_pro, 'pro', (SELECT full_name FROM public.pros WHERE id = v_pro));
END $$;

-- ---------------------------------------------------------------------------
-- 3. What people are told
-- ---------------------------------------------------------------------------
SELECT public.tt_patch('public.tt_request_assignment',
  'SELECT count(*) INTO v_n FROM public.pros p WHERE p.status = ''approved'' AND p.user_id <> b.customer_id
    AND public.tt_pro_covers(p, b.category_id, b.pincode, b.lat, b.lng, b.society_id) AND public.tt_pro_free(p.id, b.preferred_start, v_min, b.id)
    AND NOT EXISTS (SELECT 1 FROM public.booking_pro_exclusions x WHERE x.booking_id = b.id AND x.pro_id = p.id);',
  'SELECT count(*) INTO v_n FROM public.tt_eligible_pros(b.id);
  IF v_n = 0 THEN PERFORM public.tt_no_pro(b.id); END IF;',
  '''No approved Pro is free for this one'' ELSE ''Approve it and choose a Pro'' END',
  '''No approved Pro is free for this one, so it can''''t be confirmed yet'' ELSE v_n || CASE WHEN v_n = 1 THEN '' approved Pro is free'' ELSE '' approved Pros are free'' END || ''. Approve or reject it'' END');
SELECT public.tt_patch('public.approve_society_change',
  ' We are choosing a Pro approved by another society who serves your area.', ' We are looking for a Pro approved by another society who serves your area.',
  ', so we are choosing a Pro approved by another society', ', so we are looking for a Pro approved by another society');
SELECT public.tt_patch('public.release_booking',
  'We are choosing another Pro.', 'We are finding another approved Pro.', ': choosing another Pro', ': finding another Pro', 'Our team is choosing another one.', 'We are finding another approved Pro.');
SELECT public.tt_patch('public.tt_release_pro_jobs',
  'We are choosing another Pro.', 'We are finding another approved Pro.', ': choosing another Pro', ': finding another Pro', 'Our team is choosing another one.', 'We are finding another approved Pro.');
SELECT public.tt_patch('public.tt_take_back',
  'We are choosing another Pro.', 'We are finding another approved Pro.', ': choosing another Pro', ': finding another Pro', 'Our team is choosing another one.', 'We are finding another approved Pro.');
SELECT public.tt_patch('public.resolve_visit_fee', 'We are choosing another Pro for you.', 'We are finding another approved Pro for you.');
SELECT public.tt_patch('public.reschedule_booking', 'Our team will tell you if they give it to you again.', 'We will tell you if it comes to you again.');
SELECT public.tt_patch('public.save_verification_item', 'or choose another Pro.', 'or change the Pro on the job page.');
SELECT public.tt_patch('public.tt_require_visit_payment', 'Another Pro has to be chosen.', 'It needs another Pro.');
-- A request nobody could take gets a second look every few minutes: our team
-- hears once when somebody can. Approving is still up to them.
SELECT public.tt_patch('public.tt_sweep_jobs',
  'You can take the job back and choose another Pro.', 'You can take the job back, and approve it again for another Pro.',
  '  -- Set off but never arrived,', '  PERFORM public.tt_alert_once(''bookings.assign'', ''booking.pro_free'', x.reference || '': an approved Pro is free now'', ''Nobody could take this before. Approve or reject it.'', x.id, n.times::text)
  FROM public.bookings x CROSS JOIN LATERAL (SELECT count(*) AS times FROM public.booking_status_history h WHERE h.booking_id = x.id AND h.event = ''no_pro'') n
  WHERE x.status = ''open'' AND x.preferred_end > now() AND n.times > 0 AND EXISTS (SELECT 1 FROM public.tt_eligible_pros(x.id));
  -- Set off but never arrived,');

-- ---------------------------------------------------------------------------
-- 4. Who can call what
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.tt_eligible_pros(uuid), public.tt_no_pro(uuid), public.tt_auto_assign(uuid, text), public.assign_booking(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tt_eligible_pros(uuid), public.tt_no_pro(uuid), public.tt_auto_assign(uuid, text), public.assign_booking(uuid, uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.booking_outlook(uuid), public.approve_booking(uuid, text), public.change_booking_pro(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_outlook(uuid), public.approve_booking(uuid, text), public.change_booking_pro(uuid, text) TO authenticated, service_role;
DROP FUNCTION public.tt_patch(regproc, text[]);
