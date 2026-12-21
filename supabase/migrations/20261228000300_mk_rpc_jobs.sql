-- =============================================================================
-- Tap & Toggle marketplace — 4/6 Workflow functions: addresses, Pro onboarding,
-- posting jobs, the open-job pool, claiming, releasing, assignment, status
-- changes and live location.
--
-- Every write is a SECURITY DEFINER function that checks who is calling,
-- validates the change, and writes history, notifications and an audit row in
-- one transaction.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_settings()
RETURNS public.app_settings LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.app_settings WHERE id;
$$;
REVOKE ALL ON FUNCTION public.tt_settings() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_tz()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT timezone FROM public.app_settings WHERE id;
$$;
GRANT EXECUTE ON FUNCTION public.tt_tz() TO authenticated;

-- Local date + time (business timezone) → timestamptz.
CREATE OR REPLACE FUNCTION public.tt_local_ts(p_date date, p_time time)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (p_date + p_time) AT TIME ZONE public.tt_tz();
$$;
GRANT EXECUTE ON FUNCTION public.tt_local_ts(date, time) TO authenticated;

CREATE OR REPLACE FUNCTION public.tt_fmt_when(p_ts timestamptz)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT to_char(p_ts AT TIME ZONE public.tt_tz(), 'Dy DD Mon, HH12:MI AM');
$$;
REVOKE ALL ON FUNCTION public.tt_fmt_when(timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_next_reference(p_scope text, p_prefix text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_period text := to_char(now() AT TIME ZONE public.tt_tz(), 'YYMM'); v_n integer;
BEGIN
  INSERT INTO public.ref_counters(scope, period, value) VALUES (p_scope, v_period, 1)
  ON CONFLICT (scope, period) DO UPDATE SET value = public.ref_counters.value + 1
  RETURNING value INTO v_n;
  RETURN p_prefix || '-' || v_period || '-' || lpad(v_n::text, 4, '0');
END $$;
REVOKE ALL ON FUNCTION public.tt_next_reference(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_status_label(p public.booking_status)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p
    WHEN 'open' THEN 'Finding a Pro' WHEN 'assigned' THEN 'Pro assigned' WHEN 'on_the_way' THEN 'Pro on the way'
    WHEN 'arrived' THEN 'Pro arrived' WHEN 'in_progress' THEN 'Work in progress' WHEN 'awaiting_approval' THEN 'Estimate awaiting approval'
    WHEN 'work_completed' THEN 'Work completed' WHEN 'closed' THEN 'Closed' WHEN 'cancelled' THEN 'Cancelled' END;
$$;

-- In-app notification (deduplicated, never to the actor themselves). The email
-- queue trigger (migration 6) picks these rows up.
CREATE OR REPLACE FUNCTION public.tt_notify(
  p_user_id uuid, p_event text, p_title text, p_body text, p_link text, p_entity text, p_entity_id uuid, p_dedupe text
) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.notifications(user_id, event, title, body, link, entity, entity_id, dedupe_key)
  SELECT p_user_id, p_event, p_title, p_body, p_link, p_entity, p_entity_id, p_dedupe
  WHERE p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid()
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.tt_notify(uuid, text, text, text, text, text, uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_notify_booking(
  p_booking_id uuid, p_event text, p_title text, p_body text, p_customer boolean, p_staff boolean, p_pro boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  v_key text := p_event || ':' || p_booking_id::text || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS');
  u uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF p_customer THEN
    PERFORM public.tt_notify(b.customer_id, p_event, p_title, p_body, '/app/jobs/' || b.id, 'bookings', b.id, v_key);
  END IF;
  IF p_staff THEN
    FOR u IN SELECT public.tt_users_with_permission('bookings.view_all') LOOP
      PERFORM public.tt_notify(u, p_event, p_title, p_body, '/admin/jobs/' || b.id, 'bookings', b.id, v_key);
    END LOOP;
  END IF;
  IF p_pro AND b.pro_id IS NOT NULL THEN
    SELECT user_id INTO u FROM public.pros WHERE id = b.pro_id;
    PERFORM public.tt_notify(u, p_event, p_title, p_body, '/pro/jobs/' || b.id, 'bookings', b.id, v_key);
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.tt_notify_booking(uuid, text, text, text, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_booking_history(
  p_booking public.bookings, p_from public.booking_status, p_event text, p_note text, p_customer_visible boolean DEFAULT true
) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.booking_status_history(booking_id, from_status, to_status, event, note, customer_visible, actor_id)
  VALUES (p_booking.id, p_from, p_booking.status, p_event, nullif(trim(p_note), ''), p_customer_visible, auth.uid());
$$;
REVOKE ALL ON FUNCTION public.tt_booking_history(public.bookings, public.booking_status, text, text, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_price_for(p_category_id uuid, p_subcategory_id uuid)
RETURNS TABLE (pricing_type public.pricing_type, amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT sp.pricing_type, sp.amount FROM public.service_pricing sp
  WHERE sp.is_active AND (sp.subcategory_id = p_subcategory_id OR (sp.category_id = p_category_id AND sp.subcategory_id IS NULL))
  ORDER BY (sp.subcategory_id IS NOT NULL) DESC
  LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.tt_price_for(uuid, uuid) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Service areas & addresses
-- ---------------------------------------------------------------------------
-- Public pincode check (used on the landing page): only a yes/no and the area name.
CREATE OR REPLACE FUNCTION public.check_pincode(p_pincode text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN p_pincode !~ '^[1-9][0-9]{5}$' THEN jsonb_build_object('valid', false, 'served', false)
  ELSE coalesce(
    (SELECT jsonb_build_object('valid', true, 'served', true, 'area', area_name, 'city', city)
     FROM public.service_areas WHERE pincode = p_pincode AND is_active),
    jsonb_build_object('valid', true, 'served', false)) END;
$$;
GRANT EXECUTE ON FUNCTION public.check_pincode(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_address(
  p_id uuid, p_label text, p_contact_name text, p_contact_phone text, p_line1 text, p_line2 text, p_landmark text,
  p_area text, p_city text, p_state text, p_pincode text, p_lat numeric, p_lng numeric,
  p_source public.location_source, p_make_default boolean DEFAULT false
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_first boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF (p_lat IS NULL) <> (p_lng IS NULL) THEN RAISE EXCEPTION 'Location is incomplete.' USING ERRCODE = 'P0001'; END IF;
  IF p_lat IS NOT NULL AND (p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180) THEN
    RAISE EXCEPTION 'Location is not valid.' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(p_pincode, '') !~ '^[1-9][0-9]{5}$' THEN RAISE EXCEPTION 'Enter a valid 6-digit pincode.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(p_contact_phone, '') !~ '^\+[1-9][0-9]{7,14}$' THEN RAISE EXCEPTION 'Enter a valid phone number.' USING ERRCODE = 'P0001'; END IF;
  SELECT NOT EXISTS (SELECT 1 FROM public.addresses WHERE user_id = auth.uid() AND deleted_at IS NULL) INTO v_first;
  IF p_id IS NULL AND (SELECT count(*) FROM public.addresses WHERE user_id = auth.uid() AND deleted_at IS NULL) >= 10 THEN
    RAISE EXCEPTION 'You can save up to 10 addresses.' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(p_make_default, false) OR v_first THEN
    UPDATE public.addresses SET is_default = false WHERE user_id = auth.uid() AND is_default AND id IS DISTINCT FROM p_id;
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.addresses(user_id, label, contact_name, contact_phone, line1, line2, landmark, area, city, state, pincode,
      lat, lng, location_source, is_default)
    VALUES (auth.uid(), coalesce(nullif(trim(p_label), ''), 'Home'), trim(p_contact_name), p_contact_phone, trim(p_line1),
      nullif(trim(p_line2), ''), nullif(trim(p_landmark), ''), trim(p_area), trim(p_city), nullif(trim(p_state), ''), p_pincode,
      round(p_lat, 6), round(p_lng, 6), CASE WHEN p_lat IS NULL THEN 'none' ELSE coalesce(nullif(p_source, 'none'), 'map') END,
      coalesce(p_make_default, false) OR v_first)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.addresses SET label = coalesce(nullif(trim(p_label), ''), 'Home'), contact_name = trim(p_contact_name),
      contact_phone = p_contact_phone, line1 = trim(p_line1), line2 = nullif(trim(p_line2), ''), landmark = nullif(trim(p_landmark), ''),
      area = trim(p_area), city = trim(p_city), state = nullif(trim(p_state), ''), pincode = p_pincode,
      lat = round(p_lat, 6), lng = round(p_lng, 6),
      location_source = CASE WHEN p_lat IS NULL THEN 'none' ELSE coalesce(nullif(p_source, 'none'), 'map') END,
      is_default = is_default OR coalesce(p_make_default, false)
    WHERE id = p_id AND user_id = auth.uid() AND deleted_at IS NULL
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.save_address(uuid, text, text, text, text, text, text, text, text, text, text, numeric, numeric, public.location_source, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_address(uuid, text, text, text, text, text, text, text, text, text, text, numeric, numeric, public.location_source, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_address(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.addresses SET deleted_at = now(), is_default = false
  WHERE id = p_id AND user_id = auth.uid() AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  UPDATE public.addresses SET is_default = true WHERE id = (
    SELECT id FROM public.addresses WHERE user_id = auth.uid() AND deleted_at IS NULL ORDER BY created_at LIMIT 1)
    AND NOT EXISTS (SELECT 1 FROM public.addresses WHERE user_id = auth.uid() AND deleted_at IS NULL AND is_default);
END $$;
REVOKE ALL ON FUNCTION public.delete_address(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_address(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Pro onboarding
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_pro_profile(
  p_full_name text, p_phone text, p_bio text, p_experience_years integer, p_skills uuid[],
  p_base_area text, p_base_pincode text, p_base_lat numeric, p_base_lng numeric, p_radius_km numeric, p_service_pincodes text[]
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.app_settings := public.tt_settings();
  v_id uuid;
  v_pins text[];
  v_p text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF public.is_staff() THEN RAISE EXCEPTION 'Staff accounts cannot register as a Pro.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_full_name, ''))) < 2 THEN RAISE EXCEPTION 'Enter your full name.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(p_phone, '') !~ '^\+[1-9][0-9]{7,14}$' THEN RAISE EXCEPTION 'Enter a valid phone number.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(p_base_pincode, '') !~ '^[1-9][0-9]{5}$' THEN RAISE EXCEPTION 'Enter your 6-digit base pincode.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(cardinality(p_skills), 0) = 0 THEN RAISE EXCEPTION 'Choose at least one skill.' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_skills) k WHERE NOT EXISTS (SELECT 1 FROM public.service_categories c WHERE c.id = k AND c.is_active)) THEN
    RAISE EXCEPTION 'Choose skills from the list.' USING ERRCODE = 'P0001';
  END IF;
  IF p_radius_km IS NULL OR p_radius_km < 1 OR p_radius_km > s.max_radius_km THEN
    RAISE EXCEPTION 'Choose a travel radius between 1 and % km.', s.max_radius_km USING ERRCODE = 'P0001';
  END IF;
  IF (p_base_lat IS NULL) <> (p_base_lng IS NULL) THEN RAISE EXCEPTION 'Location is incomplete.' USING ERRCODE = 'P0001'; END IF;
  v_pins := ARRAY(SELECT DISTINCT trim(x) FROM unnest(coalesce(p_service_pincodes, '{}')) x WHERE trim(x) <> '');
  FOREACH v_p IN ARRAY v_pins LOOP
    IF v_p !~ '^[1-9][0-9]{5}$' THEN RAISE EXCEPTION 'Pincode % is not valid.', v_p USING ERRCODE = 'P0001'; END IF;
  END LOOP;
  IF cardinality(v_pins) > 50 THEN RAISE EXCEPTION 'List up to 50 extra pincodes.' USING ERRCODE = 'P0001'; END IF;

  INSERT INTO public.pros(user_id, full_name, phone, email, bio, experience_years, base_area, base_pincode, base_lat, base_lng,
    radius_km, service_pincodes)
  SELECT auth.uid(), trim(p_full_name), p_phone, p.email, nullif(trim(p_bio), ''), greatest(0, least(coalesce(p_experience_years, 0), 60)),
    nullif(trim(p_base_area), ''), p_base_pincode, round(p_base_lat, 6), round(p_base_lng, 6), round(p_radius_km, 1), v_pins
  FROM public.profiles p WHERE p.id = auth.uid()
  ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone, bio = EXCLUDED.bio,
    experience_years = EXCLUDED.experience_years, base_area = EXCLUDED.base_area, base_pincode = EXCLUDED.base_pincode,
    base_lat = EXCLUDED.base_lat, base_lng = EXCLUDED.base_lng, radius_km = EXCLUDED.radius_km,
    service_pincodes = EXCLUDED.service_pincodes
  RETURNING id INTO v_id;

  DELETE FROM public.pro_skills WHERE pro_id = v_id AND category_id <> ALL (p_skills);
  INSERT INTO public.pro_skills(pro_id, category_id) SELECT v_id, k FROM unnest(p_skills) k ON CONFLICT DO NOTHING;
  UPDATE public.profiles SET full_name = coalesce(full_name, trim(p_full_name)) WHERE id = auth.uid();
  PERFORM public.tt_audit('pro.profile_saved', 'pros', v_id, jsonb_build_object('skills', p_skills));
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.save_pro_profile(text, text, text, integer, uuid[], text, text, numeric, numeric, numeric, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_pro_profile(text, text, text, integer, uuid[], text, text, numeric, numeric, numeric, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_pro_photo(p_path text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, storage AS $$
BEGIN
  IF split_part(coalesce(p_path, ''), '/', 1) <> auth.uid()::text OR NOT EXISTS (
    SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'pro-photos' AND o.name = p_path) THEN
    RAISE EXCEPTION 'Upload not found.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.pros SET photo_path = p_path WHERE user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Create your Pro profile first.' USING ERRCODE = 'P0001'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_pro_photo(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_pro_photo(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.add_pro_document(p_kind public.pro_document_kind, p_path text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, storage AS $$
DECLARE v_pro public.pros%ROWTYPE; o record; v_id uuid;
BEGIN
  SELECT * INTO v_pro FROM public.pros WHERE user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Create your Pro profile first.' USING ERRCODE = 'P0001'; END IF;
  IF v_pro.status = 'suspended' THEN RAISE EXCEPTION 'Your account is suspended.' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.pro_documents WHERE pro_id = v_pro.id) >= 20 THEN
    RAISE EXCEPTION 'You can upload up to 20 documents.' USING ERRCODE = 'P0001';
  END IF;
  IF split_part(coalesce(p_path, ''), '/', 1) <> auth.uid()::text THEN RAISE EXCEPTION 'Invalid file path.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO o FROM storage.objects so WHERE so.bucket_id = 'pro-documents' AND so.name = p_path;
  IF NOT FOUND THEN RAISE EXCEPTION 'Upload not found.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.pro_documents(pro_id, kind, storage_path, mime_type, size_bytes)
  VALUES (v_pro.id, p_kind, p_path, coalesce(o.metadata->>'mimetype', 'application/octet-stream'), greatest(coalesce((o.metadata->>'size')::integer, 1), 1))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.add_pro_document(public.pro_document_kind, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_pro_document(public.pro_document_kind, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_pro_application()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_pro public.pros%ROWTYPE; u uuid;
BEGIN
  SELECT * INTO v_pro FROM public.pros WHERE user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Create your Pro profile first.' USING ERRCODE = 'P0001'; END IF;
  IF v_pro.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'Your application is already %.', v_pro.status USING ERRCODE = 'P0001'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = v_pro.id AND kind = 'id_proof' AND state <> 'rejected') THEN
    RAISE EXCEPTION 'Upload a photo ID before submitting.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.pros SET status = 'pending', submitted_at = now(), status_note = NULL WHERE id = v_pro.id;
  FOR u IN SELECT public.tt_users_with_permission('pros.approve') LOOP
    PERFORM public.tt_notify(u, 'pro.applied', 'New Pro application', v_pro.full_name || ' applied to join.',
      '/admin/pros/' || v_pro.id, 'pros', v_pro.id, 'pro.applied:' || v_pro.id || ':' || to_char(now(), 'YYYYMMDDHH24MISS'));
  END LOOP;
  PERFORM public.tt_audit('pro.submitted', 'pros', v_pro.id, '{}');
END $$;
REVOKE ALL ON FUNCTION public.submit_pro_application() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_pro_application() TO authenticated;

CREATE OR REPLACE FUNCTION public.review_pro_document(p_document_id uuid, p_state public.review_state, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission('pros.approve') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_state = 'rejected' AND length(trim(coalesce(p_note, ''))) < 3 THEN RAISE EXCEPTION 'Say why the document is rejected.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.pro_documents SET state = p_state, review_note = nullif(trim(p_note), ''), reviewed_at = now(), reviewed_by = auth.uid()
  WHERE id = p_document_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_audit('pro.document_reviewed', 'pro_documents', p_document_id, jsonb_build_object('state', p_state, 'note', p_note));
END $$;
REVOKE ALL ON FUNCTION public.review_pro_document(uuid, public.review_state, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_pro_document(uuid, public.review_state, text) TO authenticated;

-- approve | reject | suspend | reinstate
CREATE OR REPLACE FUNCTION public.review_pro(p_pro_id uuid, p_action text, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_pro public.pros%ROWTYPE; v_to public.pro_status; v_note text := nullif(trim(coalesce(p_note, '')), ''); v_title text;
BEGIN
  IF NOT public.has_permission('pros.approve') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_pro FROM public.pros WHERE id = p_pro_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pro not found.' USING ERRCODE = 'P0001'; END IF;
  v_to := CASE
    WHEN p_action = 'approve' AND v_pro.status = 'pending' THEN 'approved'
    WHEN p_action = 'reject' AND v_pro.status = 'pending' THEN 'rejected'
    WHEN p_action = 'suspend' AND v_pro.status = 'approved' THEN 'suspended'
    WHEN p_action = 'reinstate' AND v_pro.status = 'suspended' THEN 'approved'
  END::public.pro_status;
  IF v_to IS NULL THEN RAISE EXCEPTION 'A % Pro cannot be %d.', v_pro.status, p_action USING ERRCODE = 'P0001'; END IF;
  IF v_to IN ('rejected', 'suspended') AND (v_note IS NULL OR length(v_note) < 3) THEN
    RAISE EXCEPTION 'Give a reason the Pro will see.' USING ERRCODE = 'P0001';
  END IF;
  IF p_action = 'approve' AND NOT EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = v_pro.id AND kind = 'id_proof' AND state = 'verified') THEN
    RAISE EXCEPTION 'Verify the Pro''s photo ID before approving.' USING ERRCODE = 'P0001';
  END IF;
  IF v_to = 'suspended' AND EXISTS (SELECT 1 FROM public.bookings WHERE pro_id = v_pro.id
      AND status IN ('on_the_way', 'arrived', 'in_progress', 'awaiting_approval')) THEN
    RAISE EXCEPTION 'This Pro has a job in progress. Reassign or finish it first.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.pros SET status = v_to, status_note = v_note,
    approved_at = CASE WHEN v_to = 'approved' THEN now() ELSE approved_at END,
    approved_by = CASE WHEN v_to = 'approved' THEN auth.uid() ELSE approved_by END,
    availability = CASE WHEN v_to = 'approved' THEN availability ELSE 'off_duty' END
  WHERE id = v_pro.id;
  IF v_to = 'suspended' THEN
    -- Jobs the Pro claimed but has not started go back to the pool.
    DECLARE j public.bookings%ROWTYPE;
    BEGIN
      FOR j IN SELECT * FROM public.bookings WHERE pro_id = v_pro.id AND status = 'assigned' FOR UPDATE LOOP
        INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (j.id, v_pro.id, 'pro suspended') ON CONFLICT DO NOTHING;
        UPDATE public.bookings SET status = 'open', pro_id = NULL, claimed_at = NULL, assigned_by = NULL, unclaimed_alerted_at = NULL
        WHERE id = j.id RETURNING * INTO j;
        PERFORM public.tt_booking_history(j, 'assigned', 'released', 'Your Pro is no longer available. We are finding another Pro.');
        PERFORM public.tt_notify_booking(j.id, 'booking.released', j.reference || ': finding a new Pro',
          'Your Pro is no longer available. We have sent your job to other Pros nearby.', true, false, false);
        PERFORM public.tt_notify_pool(j.id);
      END LOOP;
    END;
  END IF;
  v_title := CASE v_to WHEN 'approved' THEN 'You are approved — welcome aboard!' WHEN 'rejected' THEN 'Your application needs changes'
    ELSE 'Your Pro account is suspended' END;
  PERFORM public.tt_notify(v_pro.user_id, 'pro.' || v_to::text, v_title,
    coalesce(v_note, CASE WHEN v_to = 'approved' THEN 'Go on duty to start seeing jobs near you.' ELSE '' END),
    '/pro', 'pros', v_pro.id, 'pro.' || v_to::text || ':' || v_pro.id || ':' || to_char(now(), 'YYYYMMDDHH24MISSUS'));
  PERFORM public.tt_audit('pro.' || p_action, 'pros', v_pro.id, jsonb_build_object('from', v_pro.status, 'to', v_to, 'note', v_note));
END $$;
REVOKE ALL ON FUNCTION public.review_pro(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_pro(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_my_availability(p_availability public.pro_availability)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.pros SET availability = p_availability WHERE user_id = auth.uid() AND status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only approved Pros can go on duty.' USING ERRCODE = 'P0001'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_my_availability(public.pro_availability) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_availability(public.pro_availability) TO authenticated;

-- ---------------------------------------------------------------------------
-- Matching
-- ---------------------------------------------------------------------------
-- Can this Pro take this job? Approved, on duty, has the skill, not on leave
-- that day, not excluded, within reach, and not held as someone else's offer.
CREATE OR REPLACE FUNCTION public.tt_pro_matches(p public.pros, b public.bookings)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.status = 'approved' AND p.availability = 'available'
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
REVOKE ALL ON FUNCTION public.tt_pro_matches(public.pros, public.bookings) FROM PUBLIC, anon, authenticated;

-- Tell every matching Pro about an open job.
CREATE OR REPLACE FUNCTION public.tt_notify_pool(p_booking_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; p public.pros%ROWTYPE; v_cat text; v_n integer := 0;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF b.status <> 'open' THEN RETURN 0; END IF;
  SELECT name INTO v_cat FROM public.service_categories WHERE id = b.category_id;
  FOR p IN SELECT * FROM public.pros WHERE status = 'approved' AND availability = 'available' LIMIT 500 LOOP
    IF public.tt_pro_matches(p, b) THEN
      PERFORM public.tt_notify(p.user_id, 'job.available',
        CASE WHEN b.priority = 'emergency' THEN 'EMERGENCY · ' ELSE '' END || v_cat || ' job near you',
        (b.address->>'area') || ' · ' || public.tt_fmt_when(b.preferred_start), '/pro/pool', 'bookings', b.id,
        'job.available:' || b.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
      v_n := v_n + 1;
    END IF;
  END LOOP;
  RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.tt_notify_pool(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Slots
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_check_slot(p_date date, p_slot time, p_exclude_booking uuid DEFAULT NULL)
RETURNS tstzrange LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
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
  SELECT count(*) INTO v_taken FROM public.bookings b
  WHERE b.preferred_start = v_start AND b.status <> 'cancelled' AND b.priority <> 'emergency' AND b.id IS DISTINCT FROM p_exclude_booking;
  IF v_taken >= s.max_bookings_per_slot THEN RAISE EXCEPTION 'That slot is fully booked. Please choose another time.' USING ERRCODE = 'P0001'; END IF;
  RETURN tstzrange(v_start, v_start + make_interval(mins => s.slot_minutes), '[)');
END $$;
REVOKE ALL ON FUNCTION public.tt_check_slot(date, time, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.booking_slots(p_from date, p_days integer DEFAULT 14)
RETURNS TABLE (day date, slot time, available boolean, reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.app_settings := public.tt_settings();
  v_today date := (now() AT TIME ZONE s.timezone)::date;
  d date; t time; v_start timestamptz; v_taken integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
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
      SELECT count(*) INTO v_taken FROM public.bookings b
      WHERE b.preferred_start = v_start AND b.status <> 'cancelled' AND b.priority <> 'emergency';
      day := d; slot := t;
      available := v_start > now() AND v_taken < s.max_bookings_per_slot;
      reason := CASE WHEN v_start <= now() THEN 'past' WHEN v_taken >= s.max_bookings_per_slot THEN 'full' END;
      RETURN NEXT;
      t := t + make_interval(mins => s.slot_minutes);
      EXIT WHEN t = '00:00'::time;
    END LOOP;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.booking_slots(date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_slots(date, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- Post a job
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_booking(
  p_address_id uuid, p_category_id uuid, p_subcategory_id uuid, p_description text,
  p_priority public.booking_priority DEFAULT 'normal', p_date date DEFAULT NULL, p_slot time DEFAULT NULL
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
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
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
    AND status NOT IN ('closed', 'cancelled') AND created_at > now() - interval '10 minutes' LIMIT 1;
  IF v_dup IS NOT NULL THEN RAISE EXCEPTION 'You posted this job a moment ago (%).', v_dup USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.bookings WHERE customer_id = auth.uid() AND created_at > now() - interval '1 day') >= 15 THEN
    RAISE EXCEPTION 'Too many requests today. Please contact support.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_price FROM public.tt_price_for(c.id, p_subcategory_id);
  v_ref := public.tt_next_reference('booking', 'TT');
  INSERT INTO public.bookings(reference, customer_id, address_id, address, pincode, lat, lng, category_id, subcategory_id,
    description, priority, status, preferred_start, preferred_end, pricing_type, base_amount)
  VALUES (v_ref, auth.uid(), a.id,
    jsonb_build_object('label', a.label, 'contact_name', a.contact_name, 'contact_phone', a.contact_phone, 'line1', a.line1,
      'line2', a.line2, 'landmark', a.landmark, 'area', a.area, 'city', a.city, 'state', a.state, 'pincode', a.pincode),
    a.pincode, a.lat, a.lng, c.id, p_subcategory_id, trim(p_description), p_priority, 'open', lower(v_range), upper(v_range),
    coalesce(v_price.pricing_type, 'quotation'), coalesce(v_price.amount, 0))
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
REVOKE ALL ON FUNCTION public.create_booking(uuid, uuid, uuid, text, public.booking_priority, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_booking(uuid, uuid, uuid, text, public.booking_priority, date, time) TO authenticated;

-- ---------------------------------------------------------------------------
-- The pool
-- ---------------------------------------------------------------------------
-- Open jobs this Pro can claim. Shows the area, not the street address or the
-- customer's name: those are revealed only after the claim (job_contact).
CREATE OR REPLACE FUNCTION public.open_jobs()
RETURNS TABLE (
  id uuid, reference text, category text, category_icon text, issue text, description text,
  priority public.booking_priority, preferred_start timestamptz, preferred_end timestamptz,
  area text, city text, pincode text, distance_km numeric, pricing_type public.pricing_type, base_amount numeric,
  is_offer boolean, posted_at timestamptz, photos integer
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.pros%ROWTYPE;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid();
  IF NOT FOUND OR p.status <> 'approved' THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT b.id, b.reference, c.name, c.icon, sc.name, b.description, b.priority, b.preferred_start, b.preferred_end,
    b.address->>'area', b.address->>'city', b.pincode, public.tt_distance_km(b.lat, b.lng, p.base_lat, p.base_lng),
    b.pricing_type, b.base_amount, b.offered_pro_id = p.id AND b.offer_expires_at > now(), b.created_at,
    (SELECT count(*)::integer FROM public.booking_attachments x WHERE x.booking_id = b.id)
  FROM public.bookings b
  JOIN public.service_categories c ON c.id = b.category_id
  LEFT JOIN public.service_subcategories sc ON sc.id = b.subcategory_id
  WHERE b.status = 'open' AND b.preferred_end > now() AND public.tt_pro_matches(p, b)
  ORDER BY (b.offered_pro_id = p.id) DESC NULLS LAST, (b.priority = 'emergency') DESC, b.preferred_start
  LIMIT 100;
END $$;
REVOKE ALL ON FUNCTION public.open_jobs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_jobs() TO authenticated;

-- First Pro to claim gets the job. The row lock makes concurrent claims safe:
-- the second caller waits, then sees the job is no longer open.
CREATE OR REPLACE FUNCTION public.claim_booking(p_booking_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p public.pros%ROWTYPE;
  b public.bookings%ROWTYPE;
  s public.app_settings := public.tt_settings();
  v_active integer;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid();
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
REVOKE ALL ON FUNCTION public.claim_booking(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_booking(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.release_booking(p_booking_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.pros%ROWTYPE; b public.bookings%ROWTYPE; u uuid;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid();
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
REVOKE ALL ON FUNCTION public.release_booking(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_booking(uuid, text) TO authenticated;

-- Staff fallback: put a specific approved Pro on a job (skill and area are
-- shown as warnings in the console, not enforced here).
CREATE OR REPLACE FUNCTION public.assign_booking(p_booking_id uuid, p_pro_id uuid, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; p public.pros%ROWTYPE; v_from public.booking_status; v_prev uuid; u uuid;
BEGIN
  IF NOT public.has_permission('bookings.assign') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  IF b.status NOT IN ('open', 'assigned') THEN
    RAISE EXCEPTION 'This job can no longer be reassigned — it is %.', lower(public.tt_status_label(b.status)) USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO p FROM public.pros WHERE id = p_pro_id AND status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an approved Pro.' USING ERRCODE = 'P0001'; END IF;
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
REVOKE ALL ON FUNCTION public.assign_booking(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_booking(uuid, uuid, text) TO authenticated;

-- Staff view: approved Pros ranked for a job, with the reasons.
CREATE OR REPLACE FUNCTION public.suggest_pros(p_booking_id uuid)
RETURNS TABLE (pro_id uuid, full_name text, phone text, has_skill boolean, in_area boolean, distance_km numeric,
  on_duty boolean, on_leave boolean, busy boolean, active_jobs integer, rating_avg numeric, excluded boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE;
BEGIN
  IF NOT public.has_permission('bookings.assign') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  RETURN QUERY
  SELECT p.id, p.full_name, p.phone,
    EXISTS (SELECT 1 FROM public.pro_skills k WHERE k.pro_id = p.id AND k.category_id = b.category_id),
    (b.lat IS NOT NULL AND p.base_lat IS NOT NULL AND public.tt_distance_km(b.lat, b.lng, p.base_lat, p.base_lng) <= p.radius_km)
      OR b.pincode = p.base_pincode OR b.pincode = ANY (p.service_pincodes),
    public.tt_distance_km(b.lat, b.lng, p.base_lat, p.base_lng),
    p.availability = 'available',
    EXISTS (SELECT 1 FROM public.pro_leaves l WHERE l.pro_id = p.id AND (b.preferred_start AT TIME ZONE public.tt_tz())::date BETWEEN l.starts_on AND l.ends_on),
    EXISTS (SELECT 1 FROM public.bookings o WHERE o.pro_id = p.id AND o.id <> b.id AND o.slot && b.slot
            AND o.status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval')),
    (SELECT count(*)::integer FROM public.bookings o WHERE o.pro_id = p.id AND o.status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval')),
    p.rating_avg,
    EXISTS (SELECT 1 FROM public.booking_pro_exclusions x WHERE x.booking_id = b.id AND x.pro_id = p.id)
  FROM public.pros p WHERE p.status = 'approved'
  ORDER BY 4 DESC, 5 DESC, 9 ASC, 8 DESC, 7 DESC, 6 ASC NULLS LAST, p.full_name
  LIMIT 100;
END $$;
REVOKE ALL ON FUNCTION public.suggest_pros(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.suggest_pros(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Status changes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transition_booking(p_booking_id uuid, p_to public.booking_status, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  v_from public.booking_status;
  v_office boolean := public.has_permission('bookings.manage');
  v_pro boolean;
  v_cust boolean;
  v_ok boolean;
  v_cutoff integer;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_view_booking(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_from := b.status;
  v_pro := public.is_booking_pro(b.id);
  v_cust := b.customer_id = auth.uid();
  IF v_from = p_to THEN RETURN; END IF;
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
  IF p_to = 'cancelled' THEN
    IF length(trim(coalesce(p_note, ''))) < 3 THEN RAISE EXCEPTION 'Please give a reason for cancelling.' USING ERRCODE = 'P0001'; END IF;
    IF NOT v_office AND v_from = 'assigned' AND b.priority <> 'emergency' THEN
      SELECT cancel_cutoff_hours INTO v_cutoff FROM public.app_settings WHERE id;
      IF b.preferred_start - make_interval(hours => v_cutoff) < now() THEN
        RAISE EXCEPTION 'It is too close to the visit to cancel online. Please call support.' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now(), cancel_reason = trim(p_note),
      offered_pro_id = NULL, offer_expires_at = NULL WHERE id = b.id RETURNING * INTO b;
  ELSIF p_to = 'work_completed' THEN
    UPDATE public.bookings SET status = p_to, completed_at = now() WHERE id = b.id RETURNING * INTO b;
  ELSIF p_to = 'closed' THEN
    UPDATE public.bookings SET status = p_to, closed_at = now() WHERE id = b.id RETURNING * INTO b;
  ELSE
    UPDATE public.bookings SET status = p_to WHERE id = b.id RETURNING * INTO b;
  END IF;
  PERFORM public.tt_booking_history(b, v_from,
    CASE WHEN v_from = 'work_completed' AND p_to = 'in_progress' THEN 'reopened' ELSE 'status_change' END, p_note);
  PERFORM public.tt_notify_booking(b.id, 'booking.' || p_to::text, b.reference || ': ' || public.tt_status_label(p_to),
    coalesce(nullif(trim(p_note), ''), public.tt_status_label(p_to)),
    true, v_cust OR p_to IN ('cancelled', 'closed'), p_to IN ('cancelled', 'closed', 'in_progress'));
  PERFORM public.tt_audit('booking.status_changed', 'bookings', b.id, jsonb_build_object('from', v_from, 'to', p_to, 'note', p_note));
END $$;
REVOKE ALL ON FUNCTION public.transition_booking(uuid, public.booking_status, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transition_booking(uuid, public.booking_status, text) TO authenticated;

-- Live location is only kept while the Pro is on the way; jobs that close
-- count towards the Pro's completed total.
CREATE OR REPLACE FUNCTION public.tt_booking_status_side_effects()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status <> 'on_the_way' THEN DELETE FROM public.pro_locations WHERE booking_id = NEW.id; END IF;
  IF NEW.status = 'closed' AND OLD.status <> 'closed' AND NEW.pro_id IS NOT NULL THEN
    UPDATE public.pros SET jobs_completed = jobs_completed + 1 WHERE id = NEW.pro_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tt_booking_status_side_effects() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_booking_status_side_effects ON public.bookings;
CREATE TRIGGER trg_booking_status_side_effects AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.tt_booking_status_side_effects();

CREATE OR REPLACE FUNCTION public.reschedule_booking(p_booking_id uuid, p_date date, p_slot time, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  v_from public.booking_status;
  v_office boolean := public.has_permission('bookings.manage');
  v_cutoff integer;
  v_range tstzrange;
  v_prev uuid;
  u uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT (v_office OR b.customer_id = auth.uid()) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status NOT IN ('open', 'assigned') OR b.priority = 'emergency' THEN
    RAISE EXCEPTION 'This job can no longer be rescheduled.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_office AND b.status = 'assigned' THEN
    SELECT reschedule_cutoff_hours INTO v_cutoff FROM public.app_settings WHERE id;
    IF b.preferred_start - make_interval(hours => v_cutoff) < now() THEN
      RAISE EXCEPTION 'It is too close to the visit to reschedule online. Please call support.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  v_range := public.tt_check_slot(p_date, p_slot, b.id);
  v_from := b.status; v_prev := b.pro_id;
  -- A new time frees the job: the old Pro may not be available, so it goes back to the pool.
  UPDATE public.bookings SET preferred_start = lower(v_range), preferred_end = upper(v_range),
    status = 'open', pro_id = NULL, claimed_at = NULL, assigned_by = NULL, unclaimed_alerted_at = NULL
  WHERE id = b.id RETURNING * INTO b;
  IF v_prev IS NOT NULL THEN
    SELECT user_id INTO u FROM public.pros WHERE id = v_prev;
    PERFORM public.tt_notify(u, 'booking.rescheduled', b.reference || ': rescheduled',
      'The customer moved this job to ' || public.tt_fmt_when(lower(v_range)) || '. It is back in the pool.',
      '/pro/pool', 'bookings', b.id, 'resched:' || b.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  END IF;
  PERFORM public.tt_booking_history(b, v_from, 'rescheduled',
    'New time: ' || public.tt_fmt_when(lower(v_range)) || coalesce(' · ' || nullif(trim(p_note), ''), ''));
  IF v_office THEN
    PERFORM public.tt_notify_booking(b.id, 'booking.rescheduled', b.reference || ': rescheduled',
      'New time: ' || public.tt_fmt_when(lower(v_range)), true, false, false);
  END IF;
  PERFORM public.tt_notify_pool(b.id);
  PERFORM public.tt_audit('booking.rescheduled', 'bookings', b.id, jsonb_build_object('start', lower(v_range), 'previous_pro_id', v_prev));
END $$;
REVOKE ALL ON FUNCTION public.reschedule_booking(uuid, date, time, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reschedule_booking(uuid, date, time, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Live location & contact
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_my_location(p_booking_id uuid, p_lat numeric, p_lng numeric, p_accuracy integer DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT public.is_booking_pro(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status <> 'on_the_way' THEN RAISE EXCEPTION 'Location is shared only while you are on the way.' USING ERRCODE = 'P0001'; END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Location is not valid.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.pro_locations(booking_id, pro_id, lat, lng, accuracy_m, recorded_at)
  VALUES (b.id, b.pro_id, round(p_lat, 6), round(p_lng, 6), least(greatest(p_accuracy, 0), 100000), now())
  ON CONFLICT (booking_id) DO UPDATE SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, accuracy_m = EXCLUDED.accuracy_m, recorded_at = now();
END $$;
REVOKE ALL ON FUNCTION public.update_my_location(uuid, numeric, numeric, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_location(uuid, numeric, numeric, integer) TO authenticated;

-- Customer details for the Pro, only while the Pro holds a live job.
CREATE OR REPLACE FUNCTION public.job_contact(p_booking_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('name', b.address->>'contact_name', 'phone', b.address->>'contact_phone',
    'address', b.address, 'lat', b.lat, 'lng', b.lng)
  FROM public.bookings b
  WHERE b.id = p_booking_id AND public.is_booking_pro(b.id)
    AND b.status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval', 'work_completed');
$$;
REVOKE ALL ON FUNCTION public.job_contact(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_contact(uuid) TO authenticated;

-- The Pro's public card for the customer. Phone only while the job is live.
CREATE OR REPLACE FUNCTION public.booking_pro_card(p_booking_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', p.id, 'name', p.full_name, 'photo_path', p.photo_path, 'rating_avg', p.rating_avg,
    'rating_count', p.rating_count, 'jobs_completed', p.jobs_completed, 'experience_years', p.experience_years,
    'phone', CASE WHEN b.status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval', 'work_completed') THEN p.phone END)
  FROM public.bookings b JOIN public.pros p ON p.id = b.pro_id
  WHERE b.id = p_booking_id AND (b.customer_id = auth.uid() OR public.has_permission('bookings.view_all'));
$$;
REVOKE ALL ON FUNCTION public.booking_pro_card(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_pro_card(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Notes & photos
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_internal_note(p_booking_id uuid, p_body text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT public.has_permission('notes.manage') OR NOT EXISTS (SELECT 1 FROM public.bookings WHERE id = p_booking_id) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_body, ''))) < 1 THEN RAISE EXCEPTION 'Write a note first.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.booking_internal_notes(booking_id, body, created_by) VALUES (p_booking_id, trim(p_body), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.add_internal_note(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_internal_note(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.add_booking_attachments(p_booking_id uuid, p_kind public.attachment_kind, p_paths text[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, storage AS $$
DECLARE b public.bookings%ROWTYPE; v_path text; o record; v_count integer := 0;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT (b.customer_id = auth.uid() OR public.is_booking_pro(b.id) OR public.has_permission('bookings.manage')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF b.status IN ('closed', 'cancelled') THEN RAISE EXCEPTION 'This job is closed.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(array_length(p_paths, 1), 0) > 10 THEN RAISE EXCEPTION 'Attach up to 10 photos at a time.' USING ERRCODE = 'P0001'; END IF;
  FOREACH v_path IN ARRAY coalesce(p_paths, '{}') LOOP
    IF split_part(v_path, '/', 1) <> b.id::text THEN RAISE EXCEPTION 'Invalid file path.' USING ERRCODE = 'P0001'; END IF;
    SELECT * INTO o FROM storage.objects so WHERE so.bucket_id = 'booking-media' AND so.name = v_path
      AND coalesce(so.owner_id, so.owner::text) = auth.uid()::text;
    IF NOT FOUND THEN RAISE EXCEPTION 'Upload not found.' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO public.booking_attachments(booking_id, kind, storage_path, mime_type, size_bytes, uploaded_by)
    VALUES (b.id, p_kind, v_path, coalesce(o.metadata->>'mimetype', 'image/jpeg'), greatest(coalesce((o.metadata->>'size')::integer, 1), 1), auth.uid())
    ON CONFLICT (storage_path) DO NOTHING;
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.add_booking_attachments(uuid, public.attachment_kind, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_booking_attachments(uuid, public.attachment_kind, text[]) TO authenticated;

-- ---------------------------------------------------------------------------
-- Scheduled sweep (called by the cron worker with the service role):
--  * flags jobs nobody has claimed within the configured minutes,
--  * opens expired revisit offers to the whole pool.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_sweep_jobs()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.app_settings := public.tt_settings(); b public.bookings%ROWTYPE; u uuid; v_flagged integer := 0; v_opened integer := 0;
BEGIN
  FOR b IN SELECT * FROM public.bookings WHERE status = 'open' AND offered_pro_id IS NOT NULL AND offer_expires_at <= now() FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.bookings SET offered_pro_id = NULL, offer_expires_at = NULL WHERE id = b.id;
    PERFORM public.tt_notify_pool(b.id);
    v_opened := v_opened + 1;
  END LOOP;
  FOR b IN SELECT * FROM public.bookings WHERE status = 'open' AND unclaimed_alerted_at IS NULL
           AND created_at < now() - make_interval(mins => s.unclaimed_alert_minutes)
           AND (offered_pro_id IS NULL OR offer_expires_at <= now())
           FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.bookings SET unclaimed_alerted_at = now() WHERE id = b.id;
    FOR u IN SELECT public.tt_users_with_permission('bookings.assign') LOOP
      PERFORM public.tt_notify(u, 'job.unclaimed', 'Unclaimed for ' || s.unclaimed_alert_minutes || ' min · ' || b.reference,
        (b.address->>'area') || ' · ' || public.tt_fmt_when(b.preferred_start) || '. Assign a Pro by hand.',
        '/admin/jobs/' || b.id, 'bookings', b.id, 'job.unclaimed:' || b.id);
    END LOOP;
    v_flagged := v_flagged + 1;
  END LOOP;
  RETURN jsonb_build_object('unclaimed_flagged', v_flagged, 'offers_opened', v_opened);
END $$;
REVOKE ALL ON FUNCTION public.tt_sweep_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tt_sweep_jobs() TO service_role;
