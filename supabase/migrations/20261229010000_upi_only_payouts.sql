-- Payouts are UPI-only. Earlier builds asked for bank account details too;
-- they were optional in practice and slowed Pro signup. Keep the legacy
-- columns for old rows, but never ask for, validate, or store them again.
BEGIN;

DROP FUNCTION IF EXISTS public.save_pro_profile(text, text, text, integer, uuid[], text, text, numeric, numeric, numeric, text[], text, text, text, text);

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

  INSERT INTO public.pros(user_id, full_name, phone, email, bio, experience_years, base_area, base_pincode, base_lat, base_lng,
    radius_km, service_pincodes, bank_upi_id, status, availability, submitted_at, approved_at)
  SELECT auth.uid(), trim(p_full_name), p_phone, p.email, nullif(trim(p_bio), ''), greatest(0, least(coalesce(p_experience_years, 0), 60)),
    nullif(trim(p_base_area), ''), p_base_pincode, round(p_base_lat, 6), round(p_base_lng, 6), round(p_radius_km, 1), v_pins,
    v_upi, 'approved', 'available', now(), now()
  FROM public.profiles p WHERE p.id = auth.uid()
  ON CONFLICT (user_id) DO UPDATE SET
    full_name = EXCLUDED.full_name, phone = EXCLUDED.phone, bio = EXCLUDED.bio,
    experience_years = EXCLUDED.experience_years, base_area = EXCLUDED.base_area, base_pincode = EXCLUDED.base_pincode,
    base_lat = EXCLUDED.base_lat, base_lng = EXCLUDED.base_lng, radius_km = EXCLUDED.radius_km,
    service_pincodes = EXCLUDED.service_pincodes,
    bank_upi_id = EXCLUDED.bank_upi_id,
    bank_account_holder = NULL, bank_account_number = NULL, bank_ifsc = NULL,
    status = CASE WHEN pros.status = 'suspended' THEN pros.status ELSE 'approved' END,
    status_note = CASE WHEN pros.status = 'suspended' THEN pros.status_note ELSE NULL END,
    availability = CASE WHEN pros.status = 'suspended' THEN pros.availability ELSE 'available' END,
    submitted_at = CASE WHEN pros.status = 'suspended' THEN pros.submitted_at ELSE now() END,
    approved_at = CASE WHEN pros.status = 'suspended' THEN pros.approved_at ELSE now() END
  RETURNING id INTO v_id;

  DELETE FROM public.pro_skills WHERE pro_id = v_id AND category_id <> ALL (p_skills);
  INSERT INTO public.pro_skills(pro_id, category_id) SELECT v_id, k FROM unnest(p_skills) k ON CONFLICT DO NOTHING;
  UPDATE public.profiles SET full_name = coalesce(full_name, trim(p_full_name)) WHERE id = auth.uid();
  PERFORM public.tt_audit('pro.profile_saved', 'pros', v_id, jsonb_build_object('skills', p_skills, 'payout', v_upi));
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.save_pro_profile(text, text, text, integer, uuid[], text, text, numeric, numeric, numeric, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_pro_profile(text, text, text, integer, uuid[], text, text, numeric, numeric, numeric, text[], text) TO authenticated;

COMMIT;
