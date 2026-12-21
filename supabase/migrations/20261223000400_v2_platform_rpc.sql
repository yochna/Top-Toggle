-- =============================================================================
-- Tap & Toggle v2 — 5/5 Platform & session RPCs (Phase 1).
-- Booking workflow RPCs arrive in later migrations with their phases.
-- =============================================================================

-- Next human-readable reference for a society, e.g. GVR-2612-0007.
CREATE OR REPLACE FUNCTION public.tt_next_reference(p_society_id uuid, p_scope text, p_prefix text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_code text;
  v_tz text;
  v_period text;
  v_value integer;
BEGIN
  SELECT code, timezone INTO v_code, v_tz FROM public.societies WHERE id = p_society_id;
  IF v_code IS NULL THEN RAISE EXCEPTION 'unknown society'; END IF;
  v_period := to_char(now() AT TIME ZONE v_tz, 'YYMM');
  INSERT INTO public.society_counters(society_id, scope, period, value) VALUES (p_society_id, p_scope, v_period, 1)
  ON CONFLICT (society_id, scope, period) DO UPDATE SET value = public.society_counters.value + 1
  RETURNING value INTO v_value;
  RETURN concat_ws('-', p_prefix, v_code, v_period, lpad(v_value::text, 4, '0'));
END $$;
REVOKE ALL ON FUNCTION public.tt_next_reference(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- Everything the app needs to route a signed-in user: memberships, roles,
-- permissions per society, and whether they are a platform admin.
CREATE OR REPLACE FUNCTION public.my_context()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'user_id', auth.uid(),
    'is_platform_admin', public.is_platform_admin(),
    'profile', (SELECT to_jsonb(p) - 'created_by' - 'updated_by' FROM public.profiles p WHERE p.id = auth.uid()),
    'memberships', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'member_id', m.id,
        'society_id', s.id,
        'society_name', s.name,
        'society_code', s.code,
        'society_status', s.status,
        'roles', (SELECT coalesce(jsonb_agg(r.key ORDER BY r.key), '[]'::jsonb)
                  FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.member_id = m.id),
        'permissions', to_jsonb(public.my_permissions(s.id))
      ) ORDER BY s.name)
      FROM public.society_members m
      JOIN public.societies s ON s.id = m.society_id
      WHERE m.user_id = auth.uid() AND m.status = 'active'
        AND s.status IN ('onboarding', 'active') AND s.deleted_at IS NULL
    ), '[]'::jsonb)
  )
  WHERE auth.uid() IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.my_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_context() TO authenticated;

-- Platform admin: create a society. The first administrator is attached by
-- platform_add_society_admin once the auth user exists (the server creates or
-- invites that user with the Supabase Admin API, which needs the service key).
CREATE OR REPLACE FUNCTION public.platform_create_society(
  p_name text, p_code text, p_city text DEFAULT NULL, p_state text DEFAULT NULL,
  p_pincode text DEFAULT NULL, p_address_line text DEFAULT NULL,
  p_contact_email text DEFAULT NULL, p_contact_phone text DEFAULT NULL,
  p_plan_code text DEFAULT 'starter'
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
  v_plan uuid;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin only' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.societies(name, code, city, state, pincode, address_line, contact_email, contact_phone, status)
  VALUES (trim(p_name), upper(trim(p_code)), nullif(trim(p_city), ''), nullif(trim(p_state), ''),
          nullif(trim(p_pincode), ''), nullif(trim(p_address_line), ''), nullif(trim(p_contact_email), ''),
          nullif(trim(p_contact_phone), ''), 'onboarding')
  RETURNING id INTO v_id;

  SELECT id INTO v_plan FROM public.subscription_plans WHERE code = p_plan_code AND is_active;
  IF v_plan IS NOT NULL THEN
    INSERT INTO public.society_subscriptions(society_id, plan_id, status, ends_on)
    VALUES (v_id, v_plan, 'trial', current_date + 30);
  END IF;

  PERFORM public.tt_audit(v_id, 'society.created', 'societies', v_id, jsonb_build_object('code', upper(trim(p_code))));
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.platform_create_society(text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_create_society(text, text, text, text, text, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_add_society_admin(p_society_id uuid, p_user_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_member uuid;
BEGIN
  IF NOT (public.is_platform_admin() OR public.has_permission(p_society_id, 'roles.manage')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'user has no profile' USING ERRCODE = '23503';
  END IF;
  v_member := public.tt_grant_role(p_society_id, p_user_id, 'society_admin');
  PERFORM public.tt_audit(p_society_id, 'member.admin_granted', 'society_members', v_member, jsonb_build_object('user_id', p_user_id));
  RETURN v_member;
END $$;
REVOKE ALL ON FUNCTION public.platform_add_society_admin(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_add_society_admin(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_set_society_status(p_society_id uuid, p_status public.society_status, p_reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old public.society_status;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin only' USING ERRCODE = '42501'; END IF;
  SELECT status INTO v_old FROM public.societies WHERE id = p_society_id FOR UPDATE;
  IF v_old IS NULL THEN RAISE EXCEPTION 'unknown society' USING ERRCODE = 'P0002'; END IF;
  UPDATE public.societies SET status = p_status WHERE id = p_society_id;
  PERFORM public.tt_audit(p_society_id, 'society.status_changed', 'societies', p_society_id,
    jsonb_build_object('from', v_old, 'to', p_status, 'reason', p_reason));
END $$;
REVOKE ALL ON FUNCTION public.platform_set_society_status(uuid, public.society_status, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_set_society_status(uuid, public.society_status, text) TO authenticated;

-- Platform-wide overview numbers (no resident PII).
CREATE OR REPLACE FUNCTION public.platform_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin only' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'societies', (SELECT count(*) FROM public.societies WHERE deleted_at IS NULL),
    'societies_by_status', (SELECT coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
                            FROM (SELECT status, count(*) n FROM public.societies WHERE deleted_at IS NULL GROUP BY status) x),
    'apartments', (SELECT count(*) FROM public.apartments WHERE deleted_at IS NULL),
    'members', (SELECT count(*) FROM public.society_members WHERE status = 'active'),
    'bookings_total', (SELECT count(*) FROM public.bookings),
    'bookings_30d', (SELECT count(*) FROM public.bookings WHERE created_at > now() - interval '30 days'),
    'per_society', (SELECT coalesce(jsonb_agg(row_to_json(x) ORDER BY x.name), '[]'::jsonb) FROM (
      SELECT s.id, s.name, s.code, s.status, s.created_at,
        (SELECT count(*) FROM public.apartments a WHERE a.society_id = s.id AND a.deleted_at IS NULL) AS apartments,
        (SELECT count(*) FROM public.apartment_residents r WHERE r.society_id = s.id AND r.status = 'active') AS residents,
        (SELECT count(*) FROM public.technicians t WHERE t.society_id = s.id AND t.is_active) AS technicians,
        (SELECT count(*) FROM public.bookings b WHERE b.society_id = s.id) AS bookings,
        (SELECT count(*) FROM public.bookings b WHERE b.society_id = s.id AND b.created_at > now() - interval '30 days') AS bookings_30d,
        EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
                WHERE ur.society_id = s.id AND r.key = 'society_admin') AS has_admin
      FROM public.societies s WHERE s.deleted_at IS NULL) x)
  );
END $$;
REVOKE ALL ON FUNCTION public.platform_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_overview() TO authenticated;
