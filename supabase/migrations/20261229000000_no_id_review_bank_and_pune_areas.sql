-- No photo-ID review gate. Pros register with basic info plus payout details
-- and are active as soon as they save. Also add the two Pune pincodes the
-- owner asked for. Safe to re-run.
BEGIN;

ALTER TABLE public.pros
  ADD COLUMN IF NOT EXISTS bank_upi_id text,
  ADD COLUMN IF NOT EXISTS bank_account_holder text,
  ADD COLUMN IF NOT EXISTS bank_account_number text,
  ADD COLUMN IF NOT EXISTS bank_ifsc text;

DO $$
BEGIN
  ALTER TABLE public.pros ADD CONSTRAINT pros_bank_upi_len
    CHECK (bank_upi_id IS NULL OR length(btrim(bank_upi_id)) BETWEEN 3 AND 120);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.pros ADD CONSTRAINT pros_bank_holder_len
    CHECK (bank_account_holder IS NULL OR length(btrim(bank_account_holder)) <= 120);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.pros ADD CONSTRAINT pros_bank_account_format
    CHECK (bank_account_number IS NULL OR bank_account_number ~ '^[0-9]{9,18}$');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.pros ADD CONSTRAINT pros_bank_ifsc_format
    CHECK (bank_ifsc IS NULL OR bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Remove the document-review path entirely. Basic information and payout
-- details are all we need; there is nothing for staff to verify or approve.
DROP FUNCTION IF EXISTS public.add_pro_document(public.pro_document_kind, text);
DROP FUNCTION IF EXISTS public.submit_pro_application();
DROP FUNCTION IF EXISTS public.review_pro_document(uuid, public.review_state, text);
DROP POLICY IF EXISTS p_pro_documents_read ON public.pro_documents;
DROP POLICY IF EXISTS p_pro_documents_read ON storage.objects;
DROP POLICY IF EXISTS p_pro_documents_insert ON storage.objects;
-- Do not write to storage.objects/buckets directly: Supabase blocks it with
-- storage.protect_delete. Removing the policies above is enough to stop all
-- access to the old bucket; delete any leftover objects through the Storage
-- API or dashboard if you want that space back.
DROP TABLE IF EXISTS public.pro_documents;
DROP TYPE IF EXISTS public.pro_document_kind;
DROP TYPE IF EXISTS public.review_state;

-- Staff only step in to stop or restore an account. No approval or document
-- check exists: saving the profile is enough to go live.
CREATE OR REPLACE FUNCTION public.review_pro(p_pro_id uuid, p_action text, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_pro public.pros%ROWTYPE; v_to public.pro_status; v_note text := nullif(trim(coalesce(p_note, '')), ''); v_title text;
BEGIN
  IF NOT public.has_permission('pros.approve') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_pro FROM public.pros WHERE id = p_pro_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pro not found.' USING ERRCODE = 'P0001'; END IF;
  v_to := CASE
    WHEN p_action = 'suspend' AND v_pro.status = 'approved' THEN 'suspended'
    WHEN p_action = 'reinstate' AND v_pro.status = 'suspended' THEN 'approved'
  END::public.pro_status;
  IF v_to IS NULL THEN RAISE EXCEPTION 'A % Pro cannot be %d.', v_pro.status, p_action USING ERRCODE = 'P0001'; END IF;
  IF v_to = 'suspended' AND (v_note IS NULL OR length(v_note) < 3) THEN
    RAISE EXCEPTION 'Give a reason the Pro will see.' USING ERRCODE = 'P0001';
  END IF;
  IF v_to = 'suspended' AND EXISTS (SELECT 1 FROM public.bookings WHERE pro_id = v_pro.id
      AND status IN ('on_the_way', 'arrived', 'in_progress', 'awaiting_approval')) THEN
    RAISE EXCEPTION 'This Pro has a job in progress. Reassign or finish it first.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.pros SET status = v_to,
    status_note = CASE WHEN v_to = 'approved' THEN NULL ELSE v_note END,
    approved_at = CASE WHEN v_to = 'approved' THEN now() ELSE approved_at END,
    approved_by = CASE WHEN v_to = 'approved' THEN auth.uid() ELSE approved_by END,
    availability = CASE WHEN v_to = 'suspended' THEN 'off_duty' ELSE availability END
  WHERE id = v_pro.id;
  IF v_to = 'suspended' THEN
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
  v_title := CASE WHEN v_to = 'suspended' THEN 'Your Pro account is suspended' ELSE 'Your Pro account is active again' END;
  PERFORM public.tt_notify(v_pro.user_id, 'pro.' || v_to::text, v_title,
    coalesce(v_note, CASE WHEN v_to = 'approved' THEN 'Go on duty to start seeing jobs near you.' ELSE '' END),
    '/pro', 'pros', v_pro.id, 'pro.' || v_to::text || ':' || v_pro.id || ':' || to_char(now(), 'YYYYMMDDHH24MISSUS'));
  PERFORM public.tt_audit('pro.' || p_action, 'pros', v_pro.id, jsonb_build_object('from', v_pro.status, 'to', v_to, 'note', v_note));
END $$;
REVOKE ALL ON FUNCTION public.review_pro(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_pro(uuid, text, text) TO authenticated;

-- Replace the old signature so callers cannot silently keep the no-bank version.
DROP FUNCTION IF EXISTS public.save_pro_profile(text, text, text, integer, uuid[], text, text, numeric, numeric, numeric, text[]);

CREATE OR REPLACE FUNCTION public.save_pro_profile(
  p_full_name text, p_phone text, p_bio text, p_experience_years integer, p_skills uuid[],
  p_base_area text, p_base_pincode text, p_base_lat numeric, p_base_lng numeric, p_radius_km numeric,
  p_service_pincodes text[], p_bank_upi_id text, p_bank_account_holder text,
  p_bank_account_number text, p_bank_ifsc text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.app_settings := public.tt_settings();
  v_id uuid;
  v_pins text[];
  v_p text;
  v_upi text := nullif(btrim(coalesce(p_bank_upi_id, '')), '');
  v_holder text := nullif(btrim(coalesce(p_bank_account_holder, '')), '');
  v_account text := nullif(btrim(coalesce(p_bank_account_number, '')), '');
  v_ifsc text := nullif(upper(btrim(coalesce(p_bank_ifsc, ''))), '');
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

  -- Basic info is enough to start. We only need a way to pay them.
  IF v_upi IS NULL AND (v_holder IS NULL OR v_account IS NULL OR v_ifsc IS NULL) THEN
    RAISE EXCEPTION 'Add a UPI ID, or your account holder name, account number and IFSC.' USING ERRCODE = 'P0001';
  END IF;
  IF v_upi IS NOT NULL AND length(v_upi) > 120 THEN RAISE EXCEPTION 'UPI ID is too long.' USING ERRCODE = 'P0001'; END IF;
  IF v_account IS NOT NULL AND v_account !~ '^[0-9]{9,18}$' THEN RAISE EXCEPTION 'Enter a valid bank account number.' USING ERRCODE = 'P0001'; END IF;
  IF v_ifsc IS NOT NULL AND v_ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' THEN RAISE EXCEPTION 'Enter a valid IFSC.' USING ERRCODE = 'P0001'; END IF;

  INSERT INTO public.pros(user_id, full_name, phone, email, bio, experience_years, base_area, base_pincode, base_lat, base_lng,
    radius_km, service_pincodes, bank_upi_id, bank_account_holder, bank_account_number, bank_ifsc,
    status, availability, submitted_at, approved_at)
  SELECT auth.uid(), trim(p_full_name), p_phone, p.email, nullif(trim(p_bio), ''), greatest(0, least(coalesce(p_experience_years, 0), 60)),
    nullif(trim(p_base_area), ''), p_base_pincode, round(p_base_lat, 6), round(p_base_lng, 6), round(p_radius_km, 1), v_pins,
    v_upi, v_holder, v_account, nullif(v_ifsc, ''), 'approved', 'available', now(), now()
  FROM public.profiles p WHERE p.id = auth.uid()
  ON CONFLICT (user_id) DO UPDATE SET
    full_name = EXCLUDED.full_name, phone = EXCLUDED.phone, bio = EXCLUDED.bio,
    experience_years = EXCLUDED.experience_years, base_area = EXCLUDED.base_area, base_pincode = EXCLUDED.base_pincode,
    base_lat = EXCLUDED.base_lat, base_lng = EXCLUDED.base_lng, radius_km = EXCLUDED.radius_km,
    service_pincodes = EXCLUDED.service_pincodes,
    bank_upi_id = EXCLUDED.bank_upi_id, bank_account_holder = EXCLUDED.bank_account_holder,
    bank_account_number = EXCLUDED.bank_account_number, bank_ifsc = EXCLUDED.bank_ifsc,
    status = CASE WHEN pros.status = 'suspended' THEN pros.status ELSE 'approved' END,
    status_note = CASE WHEN pros.status = 'suspended' THEN pros.status_note ELSE NULL END,
    availability = CASE WHEN pros.status = 'suspended' THEN pros.availability ELSE 'available' END,
    submitted_at = CASE WHEN pros.status = 'suspended' THEN pros.submitted_at ELSE now() END,
    approved_at = CASE WHEN pros.status = 'suspended' THEN pros.approved_at ELSE now() END
  RETURNING id INTO v_id;

  DELETE FROM public.pro_skills WHERE pro_id = v_id AND category_id <> ALL (p_skills);
  INSERT INTO public.pro_skills(pro_id, category_id) SELECT v_id, k FROM unnest(p_skills) k ON CONFLICT DO NOTHING;
  UPDATE public.profiles SET full_name = coalesce(full_name, trim(p_full_name)) WHERE id = auth.uid();
  PERFORM public.tt_audit('pro.profile_saved', 'pros', v_id, jsonb_build_object('skills', p_skills, 'payout', coalesce(v_upi, 'bank')));
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.save_pro_profile(text, text, text, integer, uuid[], text, text, numeric, numeric, numeric, text[], text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_pro_profile(text, text, text, integer, uuid[], text, text, numeric, numeric, numeric, text[], text, text, text, text) TO authenticated;

-- Pune pincodes requested by the owner.
INSERT INTO public.service_areas(pincode, area_name, city, state) VALUES
  ('410405', 'Kharadi', 'Pune', 'Maharashtra'),
  ('411001', 'Camp', 'Pune', 'Maharashtra')
ON CONFLICT (pincode) DO UPDATE SET
  is_active = true,
  area_name = EXCLUDED.area_name,
  city = EXCLUDED.city,
  state = EXCLUDED.state;

COMMIT;
