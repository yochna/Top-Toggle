-- Security and business-rule hardening from the December 2026 audit.
-- Additive: new columns, tables, functions, triggers and policies, plus
-- CREATE OR REPLACE of existing functions. No rows are deleted.
--
-- Deploy the matching app first, then this file. The new app works on the old
-- schema; the old app can't read Pro UPI IDs after this (see section 9).

-- ---------------------------------------------------------------------------
-- 1. Shared helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_alert_staff(p_permission text, p_event text, p_title text, p_body text, p_link text, p_entity text, p_entity_id uuid, p_key text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE u uuid;
BEGIN
  FOR u IN SELECT public.tt_users_with_permission(p_permission) LOOP
    PERFORM public.tt_notify(u, p_event, p_title, p_body, p_link, p_entity, p_entity_id, p_key);
  END LOOP;
END $$;

-- Tells an account holder about a change made in their own session, so someone
-- else using it is noticed. tt_notify() skips the person acting.
CREATE OR REPLACE FUNCTION public.tt_security_notice(p_user_id uuid, p_title text, p_body text, p_link text)
 RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $$
  INSERT INTO public.notifications(user_id, event, title, body, link, entity, entity_id, dedupe_key)
  VALUES (p_user_id, 'account.security', p_title, p_body, p_link, 'profiles', p_user_id,
    'security:' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'))
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
$$;

-- Jobs a Pro has not started go back to the pool.
CREATE OR REPLACE FUNCTION public.tt_release_pro_jobs(p_pro_id uuid, p_reason text)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE j public.bookings%ROWTYPE; n integer := 0;
BEGIN
  FOR j IN SELECT * FROM public.bookings WHERE pro_id = p_pro_id AND status = 'assigned' FOR UPDATE LOOP
    INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (j.id, p_pro_id, p_reason) ON CONFLICT DO NOTHING;
    UPDATE public.bookings SET status = 'open', pro_id = NULL, claimed_at = NULL, assigned_by = NULL, unclaimed_alerted_at = NULL, missed_alerted_at = NULL
    WHERE id = j.id RETURNING * INTO j;
    PERFORM public.tt_booking_history(j, 'assigned', 'released', 'Your Pro is no longer available. We are finding another Pro.');
    PERFORM public.tt_notify_booking(j.id, 'booking.released', j.reference || ': finding a new Pro',
      'Your Pro is no longer available. We have sent your job to other Pros nearby.', true, false, false);
    PERFORM public.tt_notify_pool(j.id);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS missed_alerted_at timestamptz;
COMMENT ON COLUMN public.bookings.missed_alerted_at IS 'When the customer and staff were told the visit time passed with nobody on the way.';

-- ---------------------------------------------------------------------------
-- 2. Staff and Pro accounts stay separate; nobody handles their own case
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_staff_not_pro()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.is_active AND EXISTS (SELECT 1 FROM public.pros WHERE user_id = NEW.user_id AND status <> 'deactivated') THEN
    RAISE EXCEPTION 'This account has a Pro profile. Staff need a separate account.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_staff_not_pro ON public.staff_members;
CREATE TRIGGER trg_staff_not_pro BEFORE INSERT OR UPDATE OF is_active, user_id ON public.staff_members
  FOR EACH ROW EXECUTE FUNCTION public.tt_staff_not_pro();

-- Refunds, waivers and price changes on a job the staff member booked themselves.
CREATE OR REPLACE FUNCTION public.tt_no_self_dealing()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_booking uuid;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  v_booking := CASE TG_TABLE_NAME
    WHEN 'refunds' THEN (SELECT booking_id FROM public.payments WHERE id = (to_jsonb(NEW)->>'payment_id')::uuid)
    WHEN 'gateway_refunds' THEN (SELECT p.booking_id FROM public.gateway_payments g JOIN public.payment_transactions t ON t.id = g.transaction_id
      JOIN public.payments p ON p.id = t.payment_id WHERE g.gateway_payment_id = to_jsonb(NEW)->>'gateway_payment_id')
    ELSE (to_jsonb(NEW)->>'booking_id')::uuid END;
  IF EXISTS (SELECT 1 FROM public.bookings WHERE id = v_booking AND customer_id = auth.uid()) THEN
    RAISE EXCEPTION 'This is your own job. Ask another team member to do this.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_no_self_dealing ON public.refunds;
CREATE TRIGGER trg_no_self_dealing BEFORE INSERT ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.tt_no_self_dealing();
DROP TRIGGER IF EXISTS trg_no_self_dealing ON public.gateway_refunds;
CREATE TRIGGER trg_no_self_dealing BEFORE INSERT ON public.gateway_refunds FOR EACH ROW EXECUTE FUNCTION public.tt_no_self_dealing();
DROP TRIGGER IF EXISTS trg_no_self_dealing ON public.visit_fees;
CREATE TRIGGER trg_no_self_dealing BEFORE UPDATE OF status ON public.visit_fees FOR EACH ROW
  WHEN (NEW.status IN ('waived', 'refunded') AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.tt_no_self_dealing();
DROP TRIGGER IF EXISTS trg_no_self_dealing ON public.payments;
CREATE TRIGGER trg_no_self_dealing BEFORE UPDATE OF payable_overridden, amount_payable ON public.payments FOR EACH ROW
  WHEN (NEW.payable_overridden AND NEW.amount_payable < OLD.amount_payable) EXECUTE FUNCTION public.tt_no_self_dealing();

-- ---------------------------------------------------------------------------
-- 3. Pro verification: never by yourself, never without a verified photo ID
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.review_pro(p_pro_id uuid, p_action text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE v_pro public.pros%ROWTYPE; v_to public.pro_status; v_note text := nullif(trim(coalesce(p_note, '')), ''); v_title text; v_has_id boolean;
BEGIN
  IF NOT public.has_permission('pros.approve') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_pro FROM public.pros WHERE id = p_pro_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pro not found.' USING ERRCODE = 'P0001'; END IF;
  IF v_pro.user_id = auth.uid() THEN RAISE EXCEPTION 'You cannot decide on your own account.' USING ERRCODE = '42501'; END IF;
  v_has_id := EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = v_pro.id AND kind = 'id_proof' AND state = 'verified');
  v_to := CASE
    WHEN p_action = 'approve' AND v_pro.status = 'pending' THEN 'approved'
    WHEN p_action = 'reject' AND v_pro.status = 'pending' THEN 'rejected'
    WHEN p_action = 'suspend' AND v_pro.status = 'approved' THEN 'suspended'
    WHEN p_action = 'reinstate' AND v_pro.status = 'suspended' THEN CASE WHEN v_pro.approved_by IS NULL OR NOT v_has_id THEN 'pending' ELSE 'approved' END
    WHEN p_action = 'deactivate' AND v_pro.status <> 'deactivated' THEN 'deactivated'
    -- Coming back after deactivation means being checked again.
    WHEN p_action = 'reactivate' AND v_pro.status = 'deactivated' THEN 'pending'
  END::public.pro_status;
  IF v_to IS NULL THEN RAISE EXCEPTION 'That is not possible while the Pro is %.', CASE v_pro.status WHEN 'approved' THEN 'verified' ELSE v_pro.status::text END USING ERRCODE = 'P0001'; END IF;
  IF v_to IN ('rejected', 'suspended', 'deactivated') AND (v_note IS NULL OR length(v_note) < 3) THEN
    RAISE EXCEPTION 'Give a reason the Pro will see.' USING ERRCODE = 'P0001';
  END IF;
  IF p_action = 'approve' AND NOT v_has_id THEN
    RAISE EXCEPTION 'Verify the Pro''s photo ID before approving.' USING ERRCODE = 'P0001';
  END IF;
  IF v_to IN ('suspended', 'deactivated') AND EXISTS (SELECT 1 FROM public.bookings WHERE pro_id = v_pro.id
      AND status IN ('on_the_way', 'arrived', 'in_progress', 'awaiting_approval')) THEN
    RAISE EXCEPTION 'This Pro has a job in progress. Reassign or finish it first.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.pros SET status = v_to, status_note = v_note,
    submitted_at = CASE WHEN v_to = 'pending' THEN now() ELSE submitted_at END,
    approved_at = CASE WHEN v_to = 'approved' THEN now() ELSE approved_at END,
    approved_by = CASE WHEN v_to = 'approved' THEN auth.uid() ELSE approved_by END,
    availability = CASE WHEN v_to = 'approved' THEN availability ELSE 'off_duty' END
  WHERE id = v_pro.id;
  IF v_to IN ('suspended', 'deactivated') THEN
    PERFORM public.tt_release_pro_jobs(v_pro.id, 'pro ' || v_to::text);
  END IF;
  v_title := CASE v_to WHEN 'approved' THEN 'You are verified. Welcome aboard!' WHEN 'pending' THEN 'Your Pro account is back in review' WHEN 'deactivated' THEN 'Your Pro account is deactivated' WHEN 'rejected' THEN 'Your application needs changes'
    ELSE 'Your Pro account is suspended' END;
  PERFORM public.tt_notify(v_pro.user_id, 'pro.' || v_to::text, v_title,
    coalesce(v_note, CASE WHEN v_to = 'approved' THEN 'Go on duty to start seeing jobs near you.' ELSE '' END),
    '/pro', 'pros', v_pro.id, 'pro.' || v_to::text || ':' || v_pro.id || ':' || to_char(now(), 'YYYYMMDDHH24MISSUS'));
  PERFORM public.tt_audit('pro.' || p_action, 'pros', v_pro.id, jsonb_build_object('from', v_pro.status, 'to', v_to, 'note', v_note));
END $$;

CREATE OR REPLACE FUNCTION public.review_pro_document(p_document_id uuid, p_state review_state, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE p public.pros%ROWTYPE; d public.pro_documents%ROWTYPE; v_note text := nullif(trim(coalesce(p_note, '')), '');
BEGIN
  IF NOT public.has_permission('pros.approve') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_state = 'rejected' AND length(coalesce(v_note, '')) < 3 THEN RAISE EXCEPTION 'Say why the document is rejected.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM public.pros WHERE id = (SELECT pro_id FROM public.pro_documents WHERE id = p_document_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0001'; END IF;
  IF p.user_id = auth.uid() THEN RAISE EXCEPTION 'You cannot check your own documents.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO d FROM public.pro_documents WHERE id = p_document_id FOR UPDATE;
  UPDATE public.pro_documents SET state = p_state, review_note = v_note, reviewed_at = now(), reviewed_by = auth.uid() WHERE id = d.id;
  PERFORM public.tt_audit('pro.document_reviewed', 'pro_documents', d.id, jsonb_build_object('pro_id', p.id, 'from', d.state, 'state', p_state, 'note', p_note));
  -- A verified Pro whose only accepted photo ID is withdrawn is not verified any more.
  IF d.kind = 'id_proof' AND p_state <> 'verified' AND p.status = 'approved'
     AND NOT EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = p.id AND kind = 'id_proof' AND state = 'verified') THEN
    UPDATE public.pros SET status = 'rejected', availability = 'off_duty',
      status_note = coalesce(v_note, 'Your photo ID needs to be checked again. Upload it and send your application.') WHERE id = p.id;
    PERFORM public.tt_release_pro_jobs(p.id, 'photo ID withdrawn');
    PERFORM public.tt_notify(p.user_id, 'pro.rejected', 'Your photo ID was not accepted', coalesce(v_note, 'Upload a new photo ID.'),
      '/pro', 'pros', p.id, 'pro.id_withdrawn:' || d.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
    PERFORM public.tt_audit('pro.unverified', 'pros', p.id, jsonb_build_object('from', 'approved', 'to', 'rejected', 'document_id', d.id));
  END IF;
END $$;

-- True while a customer is expecting this person.
CREATE OR REPLACE FUNCTION public.tt_pro_has_active_job(p_pro_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.bookings WHERE pro_id = p_pro_id
    AND status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval'));
$$;

CREATE OR REPLACE FUNCTION public.save_pro_profile(p_full_name text, p_phone text, p_bio text, p_experience_years integer, p_skills uuid[], p_base_area text, p_base_pincode text, p_base_lat numeric, p_base_lng numeric, p_radius_km numeric, p_service_pincodes text[], p_bank_upi_id text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
  s public.app_settings := public.tt_settings();
  v_id uuid;
  v_pins text[];
  v_p text;
  v_upi text := nullif(btrim(coalesce(p_bank_upi_id, '')), '');
  v_old public.pros%ROWTYPE;
  v_recheck boolean := false;
  u uuid;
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

  IF v_upi IS NULL THEN RAISE EXCEPTION 'Add your UPI ID.' USING ERRCODE = 'P0001'; END IF;
  IF v_upi !~ '^[^[:space:]@]+@[^[:space:]@]+$' THEN RAISE EXCEPTION 'Enter a valid UPI ID (e.g. name@bank).' USING ERRCODE = 'P0001'; END IF;
  IF length(v_upi) > 120 THEN RAISE EXCEPTION 'UPI ID is too long.' USING ERRCODE = 'P0001'; END IF;

  SELECT * INTO v_old FROM public.pros WHERE user_id = auth.uid() FOR UPDATE;
  IF v_old.status IN ('suspended', 'deactivated') THEN
    RAISE EXCEPTION 'Your Pro account is %. Contact support.', v_old.status USING ERRCODE = 'P0001';
  END IF;
  -- What staff verified was this person doing these trades. Changing the name
  -- or adding a trade sends the profile back for review.
  v_recheck := v_old.status = 'approved' AND (v_old.full_name IS DISTINCT FROM trim(p_full_name)
    OR EXISTS (SELECT 1 FROM unnest(p_skills) k WHERE NOT EXISTS (SELECT 1 FROM public.pro_skills x WHERE x.pro_id = v_old.id AND x.category_id = k)));

  IF v_recheck AND public.tt_pro_has_active_job(v_old.id) THEN
    RAISE EXCEPTION 'Finish or release your current job before changing your name or adding a trade.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.pros(user_id, full_name, phone, email, bio, experience_years, base_area, base_pincode, base_lat, base_lng,
    radius_km, service_pincodes, bank_upi_id, status, availability, submitted_at, approved_at)
  SELECT auth.uid(), trim(p_full_name), p_phone, p.email, nullif(trim(p_bio), ''), greatest(0, least(coalesce(p_experience_years, 0), 60)),
    nullif(trim(p_base_area), ''), p_base_pincode, round(p_base_lat, 6), round(p_base_lng, 6), round(p_radius_km, 1), v_pins,
    v_upi, 'draft', 'off_duty', NULL, NULL
  FROM public.profiles p WHERE p.id = auth.uid()
  ON CONFLICT (user_id) DO UPDATE SET
    full_name = EXCLUDED.full_name, phone = EXCLUDED.phone, bio = EXCLUDED.bio,
    experience_years = EXCLUDED.experience_years, base_area = EXCLUDED.base_area, base_pincode = EXCLUDED.base_pincode,
    base_lat = EXCLUDED.base_lat, base_lng = EXCLUDED.base_lng, radius_km = EXCLUDED.radius_km,
    service_pincodes = EXCLUDED.service_pincodes,
    bank_upi_id = EXCLUDED.bank_upi_id,
    bank_account_holder = NULL, bank_account_number = NULL, bank_ifsc = NULL,
    status = CASE WHEN v_recheck THEN 'pending' ELSE pros.status END,
    availability = CASE WHEN v_recheck THEN 'off_duty' ELSE pros.availability END,
    submitted_at = CASE WHEN v_recheck THEN now() ELSE pros.submitted_at END
  RETURNING id INTO v_id;

  DELETE FROM public.pro_skills WHERE pro_id = v_id AND category_id <> ALL (p_skills);
  INSERT INTO public.pro_skills(pro_id, category_id) SELECT v_id, k FROM unnest(p_skills) k ON CONFLICT DO NOTHING;
  UPDATE public.profiles SET full_name = coalesce(full_name, trim(p_full_name)) WHERE id = auth.uid();
  PERFORM public.tt_audit('pro.profile_saved', 'pros', v_id, jsonb_build_object('skills', p_skills,
    'payout_changed', v_old.id IS NOT NULL AND v_old.bank_upi_id IS DISTINCT FROM v_upi,
    'phone_changed', v_old.id IS NOT NULL AND v_old.phone IS DISTINCT FROM p_phone, 'needs_review', v_recheck));
  IF v_recheck THEN
    FOR u IN SELECT public.tt_users_with_permission('pros.approve') LOOP
      PERFORM public.tt_notify(u, 'pro.applied', 'Pro profile needs a new check', trim(p_full_name) || ' changed their name or added a trade.',
        '/admin/pros/' || v_id, 'pros', v_id, 'pro.recheck:' || v_id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
    END LOOP;
  END IF;
  -- Where money goes and who customers call: allowed, but never silent.
  IF v_old.status = 'approved' AND (v_old.bank_upi_id IS DISTINCT FROM v_upi OR v_old.phone IS DISTINCT FROM p_phone) THEN
    PERFORM public.tt_alert_staff('pros.approve', 'pro.details_changed', trim(p_full_name) || ' changed contact or payout details',
      concat_ws(' and ', CASE WHEN v_old.phone IS DISTINCT FROM p_phone THEN 'Phone number' END, CASE WHEN v_old.bank_upi_id IS DISTINCT FROM v_upi THEN 'UPI ID' END) || ' changed.',
      '/admin/pros/' || v_id, 'pros', v_id, 'pro.details:' || v_id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
    PERFORM public.tt_security_notice(auth.uid(), 'Your Pro details changed',
      'Your phone number or UPI ID was changed. If this was not you, change your password and contact support.', '/pro/profile');
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.set_pro_photo(p_path text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'storage'
AS $$
DECLARE p public.pros%ROWTYPE;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Create your Pro profile first.' USING ERRCODE = 'P0001'; END IF;
  IF p.status IN ('suspended', 'deactivated') THEN RAISE EXCEPTION 'Your account is not active. Contact support.' USING ERRCODE = 'P0001'; END IF;
  IF split_part(coalesce(p_path, ''), '/', 1) <> auth.uid()::text OR NOT EXISTS (
    SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'pro-photos' AND o.name = p_path) THEN
    RAISE EXCEPTION 'Upload not found.' USING ERRCODE = 'P0001';
  END IF;
  IF p.photo_path IS NOT DISTINCT FROM p_path THEN RETURN; END IF;
  -- Customers use this photo to recognise who is at their door.
  IF p.status = 'approved' AND public.tt_pro_has_active_job(p.id) THEN
    RAISE EXCEPTION 'Finish or release your current job before changing your photo.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.pros SET photo_path = p_path,
    status = CASE WHEN p.status = 'approved' THEN 'pending' ELSE p.status END,
    availability = CASE WHEN p.status = 'approved' THEN 'off_duty' ELSE p.availability END,
    submitted_at = CASE WHEN p.status = 'approved' THEN now() ELSE p.submitted_at END
  WHERE id = p.id;
  PERFORM public.tt_audit('pro.photo_changed', 'pros', p.id, jsonb_build_object('needs_review', p.status = 'approved'));
  IF p.status = 'approved' THEN
    PERFORM public.tt_alert_staff('pros.approve', 'pro.applied', 'Pro profile needs a new check', p.full_name || ' changed their photo.',
      '/admin/pros/' || p.id, 'pros', p.id, 'pro.recheck:' || p.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Claiming, releasing, rescheduling, missed visits
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.claim_booking(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
  -- Taking jobs and handing them back again and again leaves customers waiting.
  IF (SELECT count(*) FROM public.booking_pro_exclusions x WHERE x.pro_id = p.id AND x.reason LIKE 'released:%' AND x.created_at > now() - interval '24 hours') >= 3 THEN
    RAISE EXCEPTION 'You released 3 jobs in the last 24 hours. You can take new jobs again later, or contact support.' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_active FROM public.bookings
  WHERE pro_id = p.id AND status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval');
  IF v_active >= s.max_active_jobs_per_pro THEN
    RAISE EXCEPTION 'You already have % open jobs. Finish one before claiming more.', v_active USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    UPDATE public.bookings SET status = 'assigned', pro_id = p.id, claimed_at = now(), assigned_by = NULL,
      offered_pro_id = NULL, offer_expires_at = NULL, missed_alerted_at = NULL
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

CREATE OR REPLACE FUNCTION public.assign_booking(p_booking_id uuid, p_pro_id uuid, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
      offered_pro_id = NULL, offer_expires_at = NULL, missed_alerted_at = NULL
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

CREATE OR REPLACE FUNCTION public.release_booking(p_booking_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE p public.pros%ROWTYPE; b public.bookings%ROWTYPE; u uuid;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid() FOR NO KEY UPDATE;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF p.id IS NULL OR NOT FOUND OR b.pro_id IS DISTINCT FROM p.id THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status <> 'assigned' THEN RAISE EXCEPTION 'You can only release a job before you set off.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Tell us why you are releasing the job.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (b.id, p.id, 'released: ' || trim(p_reason))
  ON CONFLICT DO NOTHING;
  UPDATE public.bookings SET status = 'open', pro_id = NULL, claimed_at = NULL, assigned_by = NULL, unclaimed_alerted_at = NULL, missed_alerted_at = NULL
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
  IF (SELECT count(*) FROM public.booking_pro_exclusions x WHERE x.pro_id = p.id AND x.reason LIKE 'released:%' AND x.created_at > now() - interval '24 hours') = 3 THEN
    PERFORM public.tt_alert_staff('pros.approve', 'pro.releases', p.full_name || ' released 3 jobs in a day', 'They can''t take more until 24 hours have passed.',
      '/admin/pros/' || p.id, 'pros', p.id, 'pro.releases:' || p.id || ':' || b.id);
  END IF;
  PERFORM public.tt_notify_pool(b.id);
  PERFORM public.tt_audit('booking.released', 'bookings', b.id, jsonb_build_object('pro_id', p.id, 'reason', trim(p_reason)));
END $$;

CREATE OR REPLACE FUNCTION public.reschedule_booking(p_booking_id uuid, p_date date, p_slot time without time zone, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
  IF b.status NOT IN ('open', 'assigned') OR (b.priority = 'emergency' AND b.preferred_end > now()) THEN
    RAISE EXCEPTION 'This job can no longer be rescheduled.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_office AND (SELECT count(*) FROM public.booking_status_history h WHERE h.booking_id = b.id AND h.event = 'rescheduled' AND h.actor_id = b.customer_id) >= 5 THEN
    RAISE EXCEPTION 'You have moved this job 5 times. Please contact support to change it again.' USING ERRCODE = 'P0001';
  END IF;
  -- Once the time has passed with nobody on the way, the customer is free to move it.
  IF NOT v_office AND b.status = 'assigned' AND b.preferred_end > now() THEN
    SELECT reschedule_cutoff_hours INTO v_cutoff FROM public.app_settings WHERE id;
    IF b.preferred_start - make_interval(hours => v_cutoff) < now() THEN
      RAISE EXCEPTION 'It is too close to the visit to reschedule online. Please call support.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  v_range := public.tt_check_slot(p_date, p_slot, b.id);
  v_from := b.status; v_prev := b.pro_id;
  -- A new time frees the job: the old Pro may not be available, so it goes back to the pool.
  UPDATE public.bookings SET preferred_start = lower(v_range), preferred_end = upper(v_range),
    status = 'open', pro_id = NULL, claimed_at = NULL, assigned_by = NULL, unclaimed_alerted_at = NULL, missed_alerted_at = NULL,
    -- A missed emergency becomes an ordinary visit at the chosen time.
    priority = 'normal'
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

CREATE OR REPLACE FUNCTION public.transition_booking(p_booking_id uuid, p_to booking_status, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
  IF v_from = 'work_completed' AND p_to = 'in_progress' AND length(trim(coalesce(p_note, ''))) < 3 THEN
    RAISE EXCEPTION 'Say what still needs to be done.' USING ERRCODE = 'P0001';
  END IF;
  IF p_to = 'cancelled' THEN
    IF length(trim(coalesce(p_note, ''))) < 3 THEN RAISE EXCEPTION 'Please give a reason for cancelling.' USING ERRCODE = 'P0001'; END IF;
    IF NOT v_office AND v_from = 'assigned' AND b.priority <> 'emergency' AND b.preferred_end > now() THEN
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

CREATE OR REPLACE FUNCTION public.tt_sweep_jobs()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE s public.app_settings := public.tt_settings(); b public.bookings%ROWTYPE; u uuid; v_flagged integer := 0; v_opened integer := 0; v_missed integer := 0;
BEGIN
  FOR b IN SELECT * FROM public.bookings WHERE status = 'open' AND offered_pro_id IS NOT NULL AND offer_expires_at <= now() FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.bookings SET offered_pro_id = NULL, offer_expires_at = NULL WHERE id = b.id;
    PERFORM public.tt_notify_pool(b.id);
    v_opened := v_opened + 1;
  END LOOP;
  FOR b IN SELECT * FROM public.bookings WHERE status = 'open' AND unclaimed_alerted_at IS NULL AND preferred_end > now()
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
  -- The visit time is over and nobody set off: nobody can claim an open job any
  -- more, so the customer has to choose a new time. Never leave it silent.
  FOR b IN SELECT * FROM public.bookings WHERE status IN ('open', 'assigned') AND preferred_end <= now() AND missed_alerted_at IS NULL
           ORDER BY preferred_end LIMIT 200 FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.bookings SET missed_alerted_at = now() WHERE id = b.id;
    PERFORM public.tt_notify(b.customer_id, 'booking.missed',
      b.reference || CASE WHEN b.status = 'open' THEN ': no Pro was free' ELSE ': has your Pro come?' END,
      CASE WHEN b.status = 'open' THEN 'Sorry, nobody took this job in time. Choose a new time or cancel. You pay nothing.'
        ELSE 'Your visit time has passed and your Pro has not set off. Call them, choose a new time or cancel free.' END,
      '/app/jobs/' || b.id, 'bookings', b.id, 'booking.missed:' || b.id || ':' || extract(epoch FROM b.preferred_end)::bigint);
    PERFORM public.tt_alert_staff('bookings.assign', 'job.missed',
      CASE WHEN b.status = 'open' THEN 'Nobody took ' ELSE 'Pro has not set off · ' END || b.reference,
      (b.address->>'area') || ' · ' || public.tt_fmt_when(b.preferred_start) || '. Call the customer.',
      '/admin/jobs/' || b.id, 'bookings', b.id, 'job.missed:' || b.id || ':' || extract(epoch FROM b.preferred_end)::bigint);
    v_missed := v_missed + 1;
  END LOOP;
  PERFORM public.tt_sweep_visit_fees();
  RETURN jsonb_build_object('unclaimed_flagged', v_flagged, 'offers_opened', v_opened, 'missed', v_missed);
END $$;

CREATE OR REPLACE FUNCTION public.tt_sweep_visit_fees()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE r record; u uuid; n integer := 0;
BEGIN
  FOR r IN SELECT f.id, f.booking_id, f.location_check, f.arrived_at >= b.preferred_start - interval '2 hours' AS on_time, b.reference FROM public.visit_fees f JOIN public.bookings b ON b.id = f.booking_id
           WHERE f.status = 'claimed' AND f.arrived_at < now() - interval '24 hours' AND f.review_alerted_at IS NULL
           ORDER BY f.arrived_at LIMIT 200 FOR UPDATE OF b SKIP LOCKED LOOP
    -- A phone's location is weak proof, so it only counts around the booked time.
    IF r.location_check = 'match' AND r.on_time THEN
      IF public.tt_visit_fee_confirm(r.booking_id, 'location', NULL) THEN n := n + 1; END IF;
    ELSE
      UPDATE public.visit_fees SET review_alerted_at = now() WHERE id = r.id;
      FOR u IN SELECT public.tt_users_with_permission('visit_fees.manage') LOOP
        PERFORM public.tt_notify(u, 'visit_fee.review', r.reference || ': arrival not confirmed',
          'The customer has not confirmed this visit and the location could not prove it.', '/admin/visit-charges', 'bookings', r.booking_id, 'visit_fee.review:' || r.id);
      END LOOP;
    END IF;
  END LOOP;
  RETURN n;
END $$;


-- ---------------------------------------------------------------------------
-- 5. Estimates, complaints, revisits
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.decide_estimate(p_estimate_id uuid, p_approve boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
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
  IF public.is_booking_pro(b.id) OR e.created_by = auth.uid() THEN RAISE EXCEPTION 'You cannot decide on your own estimate.' USING ERRCODE = '42501'; END IF;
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

CREATE OR REPLACE FUNCTION public.create_revisit(p_complaint_id uuid, p_date date, p_slot time without time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
  c public.complaints%ROWTYPE; o public.bookings%ROWTYPE; n public.bookings%ROWTYPE; s public.app_settings := public.tt_settings();
  v_range tstzrange; v_ref text; v_offer uuid; u uuid;
BEGIN
  IF NOT public.has_permission('complaints.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.complaints WHERE id = p_complaint_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Complaint not found.' USING ERRCODE = 'P0001'; END IF;
  IF c.booking_id IS NULL THEN RAISE EXCEPTION 'This complaint is not about a job.' USING ERRCODE = 'P0001'; END IF;
  IF c.revisit_booking_id IS NOT NULL THEN RAISE EXCEPTION 'A revisit is already booked.' USING ERRCODE = 'P0001'; END IF;
  IF c.status NOT IN ('open', 'in_review', 'escalated') THEN RAISE EXCEPTION 'The complaint is closed.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO o FROM public.bookings WHERE id = c.booking_id FOR UPDATE;
  IF o.status NOT IN ('work_completed', 'closed') THEN
    RAISE EXCEPTION 'A revisit follows finished work. This job is still %.', lower(public.tt_status_label(o.status)) USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bookings WHERE revisit_of = o.id AND status NOT IN ('closed', 'cancelled')) THEN
    RAISE EXCEPTION 'A revisit for this job is already under way.' USING ERRCODE = 'P0001';
  END IF;
  v_range := public.tt_check_slot(p_date, p_slot);
  SELECT id INTO v_offer FROM public.pros WHERE id = o.pro_id AND status = 'approved';
  v_ref := public.tt_next_reference('booking', 'TT');
  INSERT INTO public.bookings(reference, customer_id, address_id, address, pincode, lat, lng, source, category_id, subcategory_id,
    description, priority, status, preferred_start, preferred_end, pricing_type, base_amount, revisit_of, offered_pro_id, offer_expires_at)
  VALUES (v_ref, o.customer_id, o.address_id, o.address, o.pincode, o.lat, o.lng, 'staff', o.category_id, o.subcategory_id,
    'Revisit for complaint ' || c.reference || ' (' || o.reference || '): ' || left(c.description, 1900), 'normal', 'open',
    lower(v_range), upper(v_range), 'free', 0, o.id, v_offer,
    CASE WHEN v_offer IS NOT NULL THEN now() + make_interval(mins => s.revisit_offer_minutes) END)
  RETURNING * INTO n;
  PERFORM public.tt_booking_history(n, NULL, 'created', 'Free revisit booked by support for complaint ' || c.reference || '.');
  IF v_offer IS NOT NULL THEN
    SELECT user_id INTO u FROM public.pros WHERE id = v_offer;
    PERFORM public.tt_notify(u, 'job.revisit_offer', 'Revisit offered to you · ' || v_ref,
      'Your customer from ' || o.reference || ' needs a revisit (free). Claim it within ' || s.revisit_offer_minutes || ' minutes.',
      '/pro/pool', 'bookings', n.id, 'revisit:' || n.id);
  ELSE
    PERFORM public.tt_notify_pool(n.id);
  END IF;
  UPDATE public.complaints SET revisit_booking_id = n.id,
    status = CASE WHEN status = 'open' THEN 'in_review'::public.complaint_status ELSE status END WHERE id = c.id;
  INSERT INTO public.complaint_history(complaint_id, from_status, to_status, note, actor_id)
  VALUES (c.id, c.status, CASE WHEN c.status = 'open' THEN 'in_review'::public.complaint_status ELSE c.status END, 'Free revisit booked: ' || v_ref, auth.uid());
  PERFORM public.tt_notify_complaint(c.id, 'complaint.revisit', c.reference || ': revisit booked',
    'A free revisit has been booked (' || v_ref || ') for ' || public.tt_fmt_when(lower(v_range)) || '.', true, false);
  PERFORM public.tt_audit('complaint.revisit_booked', 'complaints', c.id, jsonb_build_object('booking_id', n.id, 'offered_pro_id', v_offer));
  RETURN jsonb_build_object('id', n.id, 'reference', v_ref, 'offered_to', v_offer);
END $$;

CREATE OR REPLACE FUNCTION public.raise_complaint(p_booking_id uuid, p_subject text, p_description text, p_wants_revisit boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE b public.bookings%ROWTYPE; v_ref text; c public.complaints%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  -- One at a time per customer, so a double tap can't open two.
  PERFORM pg_advisory_xact_lock(hashtextextended('tt_complaint:' || auth.uid()::text, 0));
  IF p_booking_id IS NOT NULL THEN
    SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
    IF NOT FOUND OR b.customer_id <> auth.uid() THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
    IF EXISTS (SELECT 1 FROM public.complaints WHERE booking_id = b.id AND status IN ('open', 'in_review', 'escalated')) THEN
      RAISE EXCEPTION 'There is already an open complaint for this job.' USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM public.complaints WHERE booking_id = b.id) >= 5 THEN
      RAISE EXCEPTION 'You have already raised 5 complaints for this job. Please contact support.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF length(trim(coalesce(p_subject, ''))) NOT BETWEEN 3 AND 160 THEN RAISE EXCEPTION 'Add a short subject.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_description, ''))) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Describe the problem.' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.complaints WHERE customer_id = auth.uid() AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Too many complaints today. Please contact support.' USING ERRCODE = 'P0001';
  END IF;
  v_ref := public.tt_next_reference('complaint', 'CMP');
  INSERT INTO public.complaints(reference, booking_id, customer_id, pro_id, category_id, subject, description, wants_revisit, created_by)
  VALUES (v_ref, b.id, auth.uid(), b.pro_id, b.category_id, trim(p_subject), trim(p_description),
    coalesce(p_wants_revisit, false) AND b.id IS NOT NULL, auth.uid())
  RETURNING * INTO c;
  INSERT INTO public.complaint_history(complaint_id, from_status, to_status, note, actor_id) VALUES (c.id, NULL, 'open', 'Complaint raised', auth.uid());
  PERFORM public.tt_notify_complaint(c.id, 'complaint.raised', 'New complaint ' || v_ref, trim(p_subject), false, true);
  PERFORM public.tt_audit('complaint.raised', 'complaints', c.id, jsonb_build_object('reference', v_ref, 'booking_id', b.id));
  RETURN jsonb_build_object('id', c.id, 'reference', v_ref);
END $$;

CREATE OR REPLACE FUNCTION public.update_complaint(p_complaint_id uuid, p_to complaint_status, p_note text, p_internal boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
  c public.complaints%ROWTYPE; v_office boolean := public.has_permission('complaints.manage'); v_owner boolean; v_ok boolean;
  v_from public.complaint_status; v_note text := nullif(trim(coalesce(p_note, '')), '');
BEGIN
  SELECT * INTO c FROM public.complaints WHERE id = p_complaint_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_owner := c.customer_id = auth.uid();
  IF NOT (v_office OR v_owner) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_from := c.status;
  IF NOT v_office THEN
    IF (SELECT count(*) FROM public.complaint_history WHERE complaint_id = c.id AND actor_id = auth.uid() AND created_at > now() - interval '24 hours') >= 20 THEN
      RAISE EXCEPTION 'Too many messages today. Our team will reply here.' USING ERRCODE = 'P0001';
    END IF;
    IF p_to = 'open' AND v_from IN ('resolved', 'rejected') AND
       (SELECT count(*) FROM public.complaint_history WHERE complaint_id = c.id AND actor_id = auth.uid() AND to_status = 'open' AND from_status IN ('resolved', 'rejected')) >= 3 THEN
      RAISE EXCEPTION 'This complaint was reopened 3 times. Please contact support.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF p_to = v_from THEN
    IF v_note IS NULL THEN RETURN; END IF;
    IF NOT v_office AND v_from NOT IN ('open', 'in_review', 'escalated') THEN
      RAISE EXCEPTION 'This complaint is closed. Reopen it to add a comment.' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    v_ok := CASE
      WHEN v_from = 'open' AND p_to IN ('in_review', 'escalated', 'resolved', 'rejected') THEN v_office
      WHEN v_from = 'in_review' AND p_to IN ('escalated', 'resolved', 'rejected') THEN v_office
      WHEN v_from = 'escalated' AND p_to IN ('in_review', 'resolved', 'rejected') THEN v_office
      WHEN v_from IN ('resolved', 'rejected') AND p_to = 'open' THEN v_office OR (v_owner AND c.resolved_at > now() - interval '14 days')
      ELSE false END;
    IF NOT v_ok THEN RAISE EXCEPTION 'This complaint cannot move from % to %.', v_from, p_to USING ERRCODE = 'P0001'; END IF;
    IF p_to IN ('resolved', 'rejected') AND (v_note IS NULL OR length(v_note) < 3) THEN RAISE EXCEPTION 'Explain the outcome for the customer.' USING ERRCODE = 'P0001'; END IF;
    IF p_to = 'open' AND (v_note IS NULL OR length(v_note) < 3) THEN RAISE EXCEPTION 'Say why the complaint is being reopened.' USING ERRCODE = 'P0001'; END IF;
  END IF;
  IF p_internal AND NOT v_office THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_internal AND p_to IN ('resolved', 'rejected') AND p_to <> v_from THEN RAISE EXCEPTION 'The outcome must be visible to the customer.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.complaints SET status = p_to,
    resolution = CASE WHEN p_to IN ('resolved', 'rejected') AND p_to <> v_from THEN v_note WHEN p_to = 'open' THEN NULL ELSE resolution END,
    resolved_at = CASE WHEN p_to IN ('resolved', 'rejected') AND p_to <> v_from THEN now() WHEN p_to = 'open' THEN NULL ELSE resolved_at END
  WHERE id = c.id;
  INSERT INTO public.complaint_history(complaint_id, from_status, to_status, note, customer_visible, actor_id)
  VALUES (c.id, v_from, p_to, v_note, NOT coalesce(p_internal, false), auth.uid());
  IF NOT coalesce(p_internal, false) THEN
    PERFORM public.tt_notify_complaint(c.id, 'complaint.' || p_to::text,
      c.reference || CASE WHEN p_to = v_from THEN ': new comment' ELSE ': ' || replace(p_to::text, '_', ' ') END,
      coalesce(v_note, 'Status updated.'), v_office, v_owner);
  END IF;
  PERFORM public.tt_audit('complaint.updated', 'complaints', c.id, jsonb_build_object('from', v_from, 'to', p_to, 'internal', coalesce(p_internal, false)));
END $$;


-- ---------------------------------------------------------------------------
-- 6. Money records can't be edited or removed; disputes from the gateway
-- ---------------------------------------------------------------------------

DROP TRIGGER IF EXISTS trg_estimate_approvals_append_only ON public.estimate_approvals;
CREATE TRIGGER trg_estimate_approvals_append_only BEFORE UPDATE OR DELETE ON public.estimate_approvals FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

DROP TRIGGER IF EXISTS trg_payment_receipts_append_only ON public.payment_receipts;
CREATE TRIGGER trg_payment_receipts_append_only BEFORE UPDATE OR DELETE ON public.payment_receipts FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

DROP TRIGGER IF EXISTS trg_refunds_append_only ON public.refunds;
CREATE TRIGGER trg_refunds_append_only BEFORE UPDATE OR DELETE ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

CREATE OR REPLACE FUNCTION public.tt_guard_transaction()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'payment_transactions is append-only' USING ERRCODE = '42501';
  END IF;
  -- Voiding is the only change: it flips the status and adds the reason.
  IF OLD.status <> 'succeeded' OR NEW.status <> 'voided'
     OR (to_jsonb(NEW) - 'status' - 'notes' - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'notes' - 'updated_at') THEN
    RAISE EXCEPTION 'payment_transactions is append-only' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_payment_transactions_guard ON public.payment_transactions;
CREATE TRIGGER trg_payment_transactions_guard BEFORE UPDATE OR DELETE ON public.payment_transactions FOR EACH ROW EXECUTE FUNCTION public.tt_guard_transaction();


CREATE OR REPLACE FUNCTION public.record_refund(p_booking_id uuid, p_amount numeric, p_reason text, p_reference text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE b public.bookings%ROWTYPE; p public.payments%ROWTYPE; v_id uuid; v_online numeric;
BEGIN
  IF NOT public.has_permission('payments.refund') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason for the refund.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM public.payments WHERE booking_id = b.id FOR UPDATE;
  IF NOT FOUND OR p.amount_paid <= 0 THEN RAISE EXCEPTION 'Nothing has been collected for this job.' USING ERRCODE = 'P0001'; END IF;
  SELECT coalesce(sum(t.amount), 0) - coalesce((SELECT sum(r.amount_paise) FROM public.gateway_refunds r JOIN public.gateway_payments g ON g.gateway_payment_id = r.gateway_payment_id
      JOIN public.payment_transactions x ON x.id = g.transaction_id WHERE x.payment_id = p.id AND r.status = 'processed'), 0) / 100.0 INTO v_online
  FROM public.payment_transactions t WHERE t.payment_id = p.id AND t.method = 'gateway' AND t.status = 'succeeded';
  IF v_online > 0 AND round(coalesce(p_amount, 0), 2) > p.amount_paid - v_online THEN
    RAISE EXCEPTION 'The customer paid online. Use "Refund online" on that payment.' USING ERRCODE = 'P0001';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR round(p_amount, 2) > p.amount_paid - v_online THEN
    RAISE EXCEPTION 'Refund must be more than 0 and at most ₹%.', p.amount_paid - v_online USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.refunds(payment_id, amount, reason, reference, created_by)
  VALUES (p.id, round(p_amount, 2), trim(p_reason), nullif(trim(coalesce(p_reference, '')), ''), auth.uid()) RETURNING id INTO v_id;
  p.amount_paid := p.amount_paid - round(p_amount, 2);
  p.amount_refunded := p.amount_refunded + round(p_amount, 2);
  p.amount_payable := p.amount_payable - round(p_amount, 2);
  p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_paid = p.amount_paid, amount_refunded = p.amount_refunded, amount_payable = p.amount_payable,
    payable_overridden = true, status = p.status WHERE id = p.id;
  PERFORM public.tt_notify_booking(b.id, 'payment.refunded', b.reference || ': refund processed',
    'Refunded ₹' || to_char(round(p_amount, 2), 'FM9999999990.00') || ': ' || trim(p_reason), true, false, false);
  PERFORM public.tt_audit('payment.refunded', 'refunds', v_id, jsonb_build_object('booking_id', b.id, 'amount', round(p_amount, 2), 'reason', trim(p_reason)));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.void_payment(p_transaction_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE t public.payment_transactions%ROWTYPE; p public.payments%ROWTYPE;
BEGIN
  IF NOT public.has_permission('payments.refund') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  -- Same lock order as every other money function: job, then payment.
  PERFORM 1 FROM public.bookings WHERE id = (SELECT m.booking_id FROM public.payment_transactions x JOIN public.payments m ON m.id = x.payment_id WHERE x.id = p_transaction_id) FOR UPDATE;
  SELECT * INTO t FROM public.payment_transactions WHERE id = p_transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0001'; END IF;
  IF t.status <> 'succeeded' THEN RAISE EXCEPTION 'This entry is already void.' USING ERRCODE = 'P0001'; END IF;
  IF t.method = 'gateway' THEN RAISE EXCEPTION 'Online payments cannot be voided. Refund it instead.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason for voiding.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM public.payments WHERE id = t.payment_id FOR UPDATE;
  IF p.amount_paid < t.amount THEN RAISE EXCEPTION 'Part of this payment was refunded; it cannot be voided.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.payment_transactions SET status = 'voided', notes = concat_ws(' | ', notes, 'Voided: ' || trim(p_reason)) WHERE id = t.id;
  p.amount_paid := p.amount_paid - t.amount; p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_paid = p.amount_paid, status = p.status WHERE id = p.id;
  PERFORM public.tt_audit('payment.voided', 'payment_transactions', t.id, jsonb_build_object('booking_id', p.booking_id, 'amount', t.amount, 'reason', trim(p_reason)));
END $$;

CREATE TABLE IF NOT EXISTS public.gateway_disputes (
  gateway_dispute_id text PRIMARY KEY CHECK (gateway_dispute_id ~ '^disp_[A-Za-z0-9]{6,40}$'),
  gateway_payment_id text NOT NULL REFERENCES public.gateway_payments(gateway_payment_id),
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  status text NOT NULL CHECK (status IN ('open', 'under_review', 'action_required', 'won', 'lost', 'closed')),
  reason text,
  respond_by timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.gateway_disputes IS 'Chargebacks reported by signed Razorpay webhooks. Answered in the Razorpay dashboard.';
CREATE INDEX IF NOT EXISTS idx_gateway_disputes_payment ON public.gateway_disputes(gateway_payment_id);
ALTER TABLE public.gateway_disputes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gateway_disputes FROM anon, authenticated;
GRANT SELECT ON public.gateway_disputes TO authenticated;
GRANT ALL ON public.gateway_disputes TO service_role;
DROP POLICY IF EXISTS p_gateway_disputes_read ON public.gateway_disputes;
CREATE POLICY p_gateway_disputes_read ON public.gateway_disputes FOR SELECT TO authenticated USING (public.has_permission('payments.view'));

CREATE OR REPLACE FUNCTION public.tt_gateway_dispute(p_dispute_id text, p_payment_id text, p_amount_paise integer, p_status text, p_reason text, p_respond_by timestamptz)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE b public.bookings%ROWTYPE; v_old text;
BEGIN
  SELECT k.* INTO b FROM public.gateway_payments g JOIN public.payment_transactions t ON t.id = g.transaction_id
    JOIN public.payments m ON m.id = t.payment_id JOIN public.bookings k ON k.id = m.booking_id WHERE g.gateway_payment_id = p_payment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown payment' USING ERRCODE = 'P0002'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('tt_dispute:' || p_dispute_id, 0));
  SELECT status INTO v_old FROM public.gateway_disputes WHERE gateway_dispute_id = p_dispute_id;
  -- Events can arrive out of order; a final answer is never undone.
  IF v_old IN ('won', 'lost', 'closed') OR v_old = p_status THEN RETURN; END IF;
  INSERT INTO public.gateway_disputes(gateway_dispute_id, gateway_payment_id, amount_paise, status, reason, respond_by)
  VALUES (p_dispute_id, p_payment_id, p_amount_paise, p_status, left(p_reason, 200), p_respond_by)
  ON CONFLICT (gateway_dispute_id) DO UPDATE SET status = EXCLUDED.status, respond_by = coalesce(EXCLUDED.respond_by, gateway_disputes.respond_by), updated_at = now();
  PERFORM public.tt_alert_staff('payments.refund', 'payment.disputed', b.reference || ': payment dispute ' || replace(p_status, '_', ' '),
    '₹' || to_char(p_amount_paise / 100.0, 'FM9999999990.00') || CASE WHEN p_status IN ('won', 'lost', 'closed') THEN '. No answer needed.' ELSE '. Answer it in the Razorpay dashboard before the deadline.' END,
    '/admin/jobs/' || b.id, 'bookings', b.id, 'dispute:' || p_dispute_id || ':' || p_status);
  PERFORM public.tt_audit('payment.dispute', 'bookings', b.id, jsonb_build_object('dispute', p_dispute_id, 'from', v_old, 'to', p_status, 'amount_paise', p_amount_paise));
END $$;

-- ---------------------------------------------------------------------------
-- 7. WhatsApp: a matching phone number never links an account
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_wa_receive(p_wa_id text, p_message_id text, p_body text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
BEGIN
  -- Only the one-time code from the signed-in account links a chat (tt_wa_link).
  INSERT INTO public.whatsapp_contacts(wa_id, last_inbound_at) VALUES (p_wa_id, now())
  ON CONFLICT (wa_id) DO UPDATE SET last_inbound_at = now();
  INSERT INTO public.whatsapp_messages(wa_message_id, wa_id, direction, sender, body) VALUES (p_message_id, p_wa_id, 'in', 'customer', left(p_body, 4096))
  ON CONFLICT (wa_message_id) DO NOTHING;
END $$;
-- Chats linked earlier by number alone must connect again with a code.
UPDATE public.whatsapp_contacts c SET user_id = NULL, linked_at = NULL, pending_action = NULL
WHERE user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.audit_logs a WHERE a.action = 'whatsapp.linked' AND a.entity_id = c.user_id);

-- ---------------------------------------------------------------------------
-- 8. Email queue: always gives up in the end, respects a late opt-out
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.tt_claim_email_batch(p_limit integer DEFAULT 50)
 RETURNS TABLE(delivery_id uuid, attempts integer, to_email text, to_name text, title text, body text, link text, business_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
BEGIN
  -- A worker that died mid-send leaves its row queued. After five tries it is a failure staff can see.
  UPDATE public.notification_delivery_logs d SET status = 'failed', error = coalesce(d.error, 'gave up after 5 tries'), updated_at = now()
  WHERE d.channel = 'email' AND d.status = 'queued' AND d.attempts >= 5 AND d.next_attempt_at <= now();
  UPDATE public.notification_delivery_logs d SET status = 'skipped', error = 'turned off by user', updated_at = now()
  FROM public.notifications n JOIN public.notification_preferences np ON np.user_id = n.user_id
  WHERE n.id = d.notification_id AND d.channel = 'email' AND d.status = 'queued' AND d.next_attempt_at <= now()
    AND np.channel = 'email' AND np.event IN ('*', n.event) AND NOT np.enabled;
  RETURN QUERY
  WITH picked AS (
    SELECT d.id FROM public.notification_delivery_logs d
    WHERE d.channel = 'email' AND d.status = 'queued' AND d.next_attempt_at <= now()
    ORDER BY d.next_attempt_at
    LIMIT greatest(1, least(p_limit, 200))
    FOR UPDATE SKIP LOCKED
  ), upd AS (
    UPDATE public.notification_delivery_logs d
       SET attempts = d.attempts + 1, next_attempt_at = now() + interval '10 minutes', updated_at = now()
      FROM picked WHERE d.id = picked.id
    RETURNING d.id, d.attempts, d.notification_id
  )
  SELECT upd.id, upd.attempts, coalesce(p.email::text, u.email), p.full_name, n.title, n.body, n.link, s.business_name
  FROM upd
  JOIN public.notifications n ON n.id = upd.notification_id
  JOIN auth.users u ON u.id = n.user_id
  LEFT JOIN public.profiles p ON p.id = n.user_id
  CROSS JOIN public.app_settings s;
END $$;


-- ---------------------------------------------------------------------------
-- 9. Privacy: payout IDs, customer photos, a record of who looked
-- ---------------------------------------------------------------------------
-- Every column of pros except the payout ones. Support staff open Pro records
-- but have no reason to read where a Pro is paid.
DO $$
DECLARE v_cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ') INTO v_cols FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'pros' AND column_name NOT LIKE 'bank\_%';
  REVOKE SELECT ON public.pros FROM authenticated;
  EXECUTE 'GRANT SELECT (' || v_cols || ') ON public.pros TO authenticated';
END $$;

-- The Pro, the staff who verify Pros, and finance.
CREATE OR REPLACE FUNCTION public.pro_payout(p_pro_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE p public.pros%ROWTYPE; v_staff boolean := public.has_permission('pros.approve') OR public.has_permission('payments.refund');
BEGIN
  SELECT * INTO p FROM public.pros WHERE CASE WHEN p_pro_id IS NULL THEN user_id = auth.uid() ELSE id = p_pro_id END;
  IF NOT FOUND OR NOT (p.user_id = auth.uid() OR v_staff) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('upi_id', p.bank_upi_id, 'shared_with', CASE WHEN v_staff THEN coalesce(
    (SELECT jsonb_agg(x.id) FROM public.pros x WHERE x.id <> p.id AND lower(x.bank_upi_id) = lower(p.bank_upi_id)), '[]'::jsonb) END);
END $$;

-- A Pro sees the customer's photos while the job is theirs to do, not for ever.
CREATE OR REPLACE FUNCTION public.can_view_booking_media(p_booking_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT public.is_booking_customer(p_booking_id) OR public.has_permission('bookings.view_all')
    OR (public.is_booking_pro(p_booking_id) AND EXISTS (SELECT 1 FROM public.bookings WHERE id = p_booking_id AND status NOT IN ('closed', 'cancelled')));
$$;
DROP POLICY IF EXISTS p_booking_attachments_read ON public.booking_attachments;
CREATE POLICY p_booking_attachments_read ON public.booking_attachments FOR SELECT TO authenticated USING (public.can_view_booking_media(booking_id));
DROP POLICY IF EXISTS p_booking_media_read ON storage.objects;
CREATE POLICY p_booking_media_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'booking-media' AND public.can_view_booking_media(public.tt_path_uuid(name, 1)));

-- Staff pages call this when they show a customer's contact details or address,
-- a Pro's ID document, or an export. One entry an hour per person and record.
CREATE OR REPLACE FUNCTION public.log_private_view(p_kind text, p_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_action text := 'viewed.' || p_kind;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('job', 'customers', 'pro', 'pro_document', 'export', 'whatsapp') THEN RAISE EXCEPTION 'unknown kind' USING ERRCODE = '22023'; END IF;
  IF p_kind <> 'export' AND EXISTS (SELECT 1 FROM public.audit_logs a WHERE a.actor_id = auth.uid() AND a.action = v_action
      AND a.entity_id IS NOT DISTINCT FROM p_id AND a.created_at > now() - interval '1 hour') THEN RETURN; END IF;
  PERFORM public.tt_audit(v_action, CASE p_kind WHEN 'job' THEN 'bookings' WHEN 'customers' THEN 'profiles' WHEN 'pro' THEN 'pros'
    WHEN 'pro_document' THEN 'pro_documents' WHEN 'whatsapp' THEN 'whatsapp_contacts' ELSE 'reports' END, p_id,
    CASE WHEN p_note IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('note', left(p_note, 200)) END);
END $$;

-- ---------------------------------------------------------------------------
-- 10. Uploads: who, where, and how many
-- ---------------------------------------------------------------------------
-- Files can't be replaced or removed by users, so a cap on the folder is a cap
-- on what one account can store.
CREATE OR REPLACE FUNCTION public.storage_room_left(p_bucket text, p_folder text, p_max integer)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'storage'
AS $$
  SELECT (SELECT count(*) FROM (SELECT 1 FROM storage.objects o WHERE o.bucket_id = p_bucket AND o.name LIKE p_folder || '/%' LIMIT p_max) x) < p_max;
$$;
DROP POLICY IF EXISTS p_pro_photos_insert ON storage.objects;
CREATE POLICY p_pro_photos_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'pro-photos' AND public.tt_path_uuid(name, 1) = auth.uid() AND public.current_pro_id() IS NOT NULL
    AND public.storage_room_left('pro-photos', auth.uid()::text, 20));
DROP POLICY IF EXISTS p_pro_documents_insert ON storage.objects;
CREATE POLICY p_pro_documents_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'pro-documents' AND public.tt_path_uuid(name, 1) = auth.uid() AND public.current_pro_id() IS NOT NULL
    AND public.storage_room_left('pro-documents', auth.uid()::text, 30));
DROP POLICY IF EXISTS p_booking_media_insert ON storage.objects;
CREATE POLICY p_booking_media_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'booking-media' AND EXISTS (SELECT 1 FROM public.bookings b
    WHERE b.id = public.tt_path_uuid(objects.name, 1) AND b.status <> ALL (ARRAY['closed'::public.booking_status, 'cancelled'::public.booking_status])
      AND (public.is_booking_customer(b.id) OR public.is_booking_pro(b.id) OR public.has_permission('bookings.manage')))
    AND public.storage_room_left('booking-media', public.tt_path_uuid(name, 1)::text, 60));

CREATE OR REPLACE FUNCTION public.add_booking_attachments(p_booking_id uuid, p_kind attachment_kind, p_paths text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'storage'
AS $$
DECLARE b public.bookings%ROWTYPE; v_path text; o record; v_count integer := 0;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT (b.customer_id = auth.uid() OR public.is_booking_pro(b.id) OR public.has_permission('bookings.manage')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  -- 'issue' photos are the customer's account of the problem.
  IF p_kind = 'issue' AND b.customer_id <> auth.uid() AND NOT public.has_permission('bookings.manage') THEN
    RAISE EXCEPTION 'Only the customer can add photos of the problem.' USING ERRCODE = 'P0001';
  END IF;
  IF b.status IN ('closed', 'cancelled') THEN RAISE EXCEPTION 'This job is closed.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(array_length(p_paths, 1), 0) > 10 THEN RAISE EXCEPTION 'Attach up to 10 photos at a time.' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.booking_attachments WHERE booking_id = b.id) + coalesce(array_length(p_paths, 1), 0) > 40 THEN
    RAISE EXCEPTION 'A job can have up to 40 photos.' USING ERRCODE = 'P0001';
  END IF;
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


-- ---------------------------------------------------------------------------
-- 11. Who can call the new functions
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION
  public.tt_alert_staff(text, text, text, text, text, text, uuid, text), public.tt_security_notice(uuid, text, text, text),
  public.tt_release_pro_jobs(uuid, text), public.tt_pro_has_active_job(uuid), public.tt_staff_not_pro(), public.tt_no_self_dealing(),
  public.tt_guard_transaction(), public.tt_gateway_dispute(text, text, integer, text, text, timestamptz)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tt_gateway_dispute(text, text, integer, text, text, timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.pro_payout(uuid), public.can_view_booking_media(uuid), public.log_private_view(text, uuid, text), public.storage_room_left(text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pro_payout(uuid), public.can_view_booking_media(uuid), public.log_private_view(text, uuid, text), public.storage_room_left(text, text, integer) TO authenticated, service_role;
