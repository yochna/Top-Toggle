-- =============================================================================
-- Technician verification. New Pros start as draft, upload a private photo ID,
-- submit, and work only after an authorised staff member approves them.
--
-- WHAT THIS CHANGES FOR LIVE DATA: Pros who went live without any staff review
-- (approved_by IS NULL) return to 'pending' and stop receiving new jobs until
-- staff approve them. Jobs they already hold stay with them and can be finished.
-- Nothing is deleted.
-- =============================================================================
BEGIN;

DO $$ BEGIN CREATE TYPE public.pro_document_kind AS ENUM ('id_proof', 'address_proof', 'certificate', 'other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.review_state AS ENUM ('pending', 'verified', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.pro_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE CASCADE,
  kind public.pro_document_kind NOT NULL,
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  state public.review_state NOT NULL DEFAULT 'pending',
  review_note text,
  reviewed_at timestamptz,
  reviewed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pro_documents_pro ON public.pro_documents(pro_id, created_at DESC);
ALTER TABLE public.pro_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pro_documents FROM anon, authenticated;
GRANT SELECT ON public.pro_documents TO authenticated;
GRANT ALL ON public.pro_documents TO service_role;

-- Identity documents: the Pro and the staff who approve Pros. Nobody else,
-- including other staff who can see Pro profiles.
DROP POLICY IF EXISTS p_pro_documents_read ON public.pro_documents;
CREATE POLICY p_pro_documents_read ON public.pro_documents FOR SELECT TO authenticated
  USING (pro_id = public.current_pro_id() OR public.has_permission('pros.approve'));
DROP POLICY IF EXISTS p_pro_documents_read ON storage.objects;
CREATE POLICY p_pro_documents_read ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'pro-documents' AND (public.tt_path_uuid(name, 1) = auth.uid() OR public.has_permission('pros.approve'))
);
DROP POLICY IF EXISTS p_pro_documents_insert ON storage.objects;
CREATE POLICY p_pro_documents_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'pro-documents' AND public.tt_path_uuid(name, 1) = auth.uid() AND public.current_pro_id() IS NOT NULL
);

CREATE OR REPLACE FUNCTION public.save_pro_profile(
  p_full_name text, p_phone text, p_bio text, p_experience_years integer, p_skills uuid[],
  p_base_area text, p_base_pincode text, p_base_lat numeric, p_base_lng numeric, p_radius_km numeric,
  p_service_pincodes text[], p_bank_upi_id text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
    'payout_changed', v_old.id IS NOT NULL AND v_old.bank_upi_id IS DISTINCT FROM v_upi, 'needs_review', v_recheck));
  IF v_recheck THEN
    FOR u IN SELECT public.tt_users_with_permission('pros.approve') LOOP
      PERFORM public.tt_notify(u, 'pro.applied', 'Pro profile needs a new check', trim(p_full_name) || ' changed their name or added a trade.',
        '/admin/pros/' || v_id, 'pros', v_id, 'pro.recheck:' || v_id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
    END LOOP;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.add_pro_document(p_kind public.pro_document_kind, p_path text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, storage AS $$
DECLARE v_pro public.pros%ROWTYPE; o record; v_id uuid;
BEGIN
  SELECT * INTO v_pro FROM public.pros WHERE user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Create your Pro profile first.' USING ERRCODE = 'P0001'; END IF;
  IF v_pro.status IN ('suspended', 'deactivated') THEN RAISE EXCEPTION 'Your account is not active. Contact support.' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.pro_documents WHERE pro_id = v_pro.id) >= 20 THEN
    RAISE EXCEPTION 'You can upload up to 20 documents.' USING ERRCODE = 'P0001';
  END IF;
  IF split_part(coalesce(p_path, ''), '/', 1) <> auth.uid()::text THEN RAISE EXCEPTION 'Invalid file path.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO o FROM storage.objects so WHERE so.bucket_id = 'pro-documents' AND so.name = p_path
    AND coalesce(so.owner_id, so.owner::text) = auth.uid()::text;
  IF NOT FOUND THEN RAISE EXCEPTION 'Upload not found.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.pro_documents(pro_id, kind, storage_path, mime_type, size_bytes)
  VALUES (v_pro.id, p_kind, p_path, coalesce(o.metadata->>'mimetype', 'application/octet-stream'), greatest(coalesce((o.metadata->>'size')::integer, 1), 1))
  RETURNING id INTO v_id;
  PERFORM public.tt_audit('pro.document_added', 'pro_documents', v_id, jsonb_build_object('pro_id', v_pro.id, 'kind', p_kind));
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
  IF v_pro.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION 'There is nothing to submit right now.' USING ERRCODE = 'P0001'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = v_pro.id AND kind = 'id_proof' AND state <> 'rejected') THEN
    RAISE EXCEPTION 'Upload a photo ID before submitting.' USING ERRCODE = 'P0001';
  END IF;
  IF v_pro.bank_upi_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.pro_skills WHERE pro_id = v_pro.id) THEN
    RAISE EXCEPTION 'Complete your profile before submitting.' USING ERRCODE = 'P0001';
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

-- approve | reject | suspend | reinstate | deactivate | reactivate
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
    WHEN p_action = 'reinstate' AND v_pro.status = 'suspended' THEN CASE WHEN v_pro.approved_by IS NULL THEN 'pending' ELSE 'approved' END
    WHEN p_action = 'deactivate' AND v_pro.status <> 'deactivated' THEN 'deactivated'
    -- Coming back after deactivation means being checked again.
    WHEN p_action = 'reactivate' AND v_pro.status = 'deactivated' THEN 'pending'
  END::public.pro_status;
  IF v_to IS NULL THEN RAISE EXCEPTION 'That is not possible while the Pro is %.', CASE v_pro.status WHEN 'approved' THEN 'verified' ELSE v_pro.status::text END USING ERRCODE = 'P0001'; END IF;
  IF v_to IN ('rejected', 'suspended', 'deactivated') AND (v_note IS NULL OR length(v_note) < 3) THEN
    RAISE EXCEPTION 'Give a reason the Pro will see.' USING ERRCODE = 'P0001';
  END IF;
  IF p_action = 'approve' AND NOT EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = v_pro.id AND kind = 'id_proof' AND state = 'verified') THEN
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
    -- Jobs the Pro claimed but has not started go back to the pool.
    DECLARE j public.bookings%ROWTYPE;
    BEGIN
      FOR j IN SELECT * FROM public.bookings WHERE pro_id = v_pro.id AND status = 'assigned' FOR UPDATE LOOP
        INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (j.id, v_pro.id, 'pro ' || v_to::text) ON CONFLICT DO NOTHING;
        UPDATE public.bookings SET status = 'open', pro_id = NULL, claimed_at = NULL, assigned_by = NULL, unclaimed_alerted_at = NULL
        WHERE id = j.id RETURNING * INTO j;
        PERFORM public.tt_booking_history(j, 'assigned', 'released', 'Your Pro is no longer available. We are finding another Pro.');
        PERFORM public.tt_notify_booking(j.id, 'booking.released', j.reference || ': finding a new Pro',
          'Your Pro is no longer available. We have sent your job to other Pros nearby.', true, false, false);
        PERFORM public.tt_notify_pool(j.id);
      END LOOP;
    END;
  END IF;
  v_title := CASE v_to WHEN 'approved' THEN 'You are verified. Welcome aboard!' WHEN 'pending' THEN 'Your Pro account is back in review' WHEN 'deactivated' THEN 'Your Pro account is deactivated' WHEN 'rejected' THEN 'Your application needs changes'
    ELSE 'Your Pro account is suspended' END;
  PERFORM public.tt_notify(v_pro.user_id, 'pro.' || v_to::text, v_title,
    coalesce(v_note, CASE WHEN v_to = 'approved' THEN 'Go on duty to start seeing jobs near you.' ELSE '' END),
    '/pro', 'pros', v_pro.id, 'pro.' || v_to::text || ':' || v_pro.id || ':' || to_char(now(), 'YYYYMMDDHH24MISSUS'));
  PERFORM public.tt_audit('pro.' || p_action, 'pros', v_pro.id, jsonb_build_object('from', v_pro.status, 'to', v_to, 'note', v_note));
END $$;
REVOKE ALL ON FUNCTION public.review_pro(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_pro(uuid, text, text) TO authenticated;

-- Pros nobody ever reviewed go to the review queue (see header).
UPDATE public.pros SET status = 'pending', availability = 'off_duty',
  submitted_at = coalesce(submitted_at, now()), status_note = 'Upload a photo ID so our team can verify you.'
WHERE status = 'approved' AND approved_by IS NULL;

UPDATE public.permissions SET description = 'Verify, reject, suspend and deactivate Pros; see their ID documents' WHERE key = 'pros.approve';
UPDATE public.permissions SET description = 'See Pro profiles and performance' WHERE key = 'pros.view';

COMMIT;
