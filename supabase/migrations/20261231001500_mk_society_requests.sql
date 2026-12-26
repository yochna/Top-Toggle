-- A society admin asks for access on the website. Our team approves it with one
-- button, which also adds the society when it is new.
--
-- Asking gives no rights. Only our team (societies.manage) can approve, and the
-- existing rules still decide who may be a society admin: save_society and
-- set_society_admin do the work. Adds one table; no existing row changes.

CREATE TABLE public.society_access_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  society_id uuid REFERENCES public.society(id) ON DELETE CASCADE,
  -- What they typed when their society wasn't in the list.
  name text, area text, city text, pincode text,
  contact_name text NOT NULL,
  position text NOT NULL,
  phone text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  CHECK (society_id IS NOT NULL OR (name IS NOT NULL AND area IS NOT NULL AND city IS NOT NULL AND pincode IS NOT NULL))
);
CREATE UNIQUE INDEX society_access_one_pending ON public.society_access_requests(user_id) WHERE status = 'pending';
CREATE INDEX society_access_user ON public.society_access_requests(user_id, created_at DESC);
CREATE INDEX society_access_society ON public.society_access_requests(society_id);
ALTER TABLE public.society_access_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.society_access_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.society_access_requests TO authenticated;
GRANT ALL ON public.society_access_requests TO service_role;
CREATE POLICY p_society_access_read ON public.society_access_requests FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_permission('societies.manage')));

CREATE FUNCTION public.request_society_access(p_society_id uuid, p_name text, p_area text, p_city text, p_pincode text, p_contact_name text, p_position text, p_phone text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_user uuid := auth.uid(); v_id uuid; v_society uuid; v_name text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.profiles WHERE id = v_user FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user AND email IS NOT NULL AND email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Confirm your email first, then send this again.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = v_user AND is_active) OR EXISTS (SELECT 1 FROM public.pros WHERE user_id = v_user AND status <> 'deactivated') THEN
    RAISE EXCEPTION 'This account is already a Pro or on our team. A society admin needs a separate account.' USING ERRCODE = 'P0001';
  END IF;
  IF length(trim(coalesce(p_contact_name, ''))) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Enter your name.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_position, ''))) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'Enter your role in the society.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(p_phone, '') !~ '^\+[1-9][0-9]{7,14}$' THEN RAISE EXCEPTION 'Enter a valid mobile number.' USING ERRCODE = 'P0001'; END IF;
  IF p_society_id IS NOT NULL THEN
    SELECT id, name INTO v_society, v_name FROM public.society WHERE id = p_society_id AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Choose your society again.' USING ERRCODE = 'P0001'; END IF;
  ELSE
    IF length(trim(coalesce(p_name, ''))) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Enter the society''s name.' USING ERRCODE = 'P0001'; END IF;
    IF length(trim(coalesce(p_area, ''))) NOT BETWEEN 2 AND 120 OR length(trim(coalesce(p_city, ''))) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'Enter the area and city.' USING ERRCODE = 'P0001'; END IF;
    IF coalesce(p_pincode, '') !~ '^[1-9][0-9]{5}$' THEN RAISE EXCEPTION 'Enter a valid 6-digit pincode.' USING ERRCODE = 'P0001'; END IF;
    v_name := trim(p_name);
  END IF;
  IF EXISTS (SELECT 1 FROM public.society_access_requests WHERE user_id = v_user AND status = 'pending') THEN
    RAISE EXCEPTION 'You have already asked. We will tell you when it is decided.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.society_admins WHERE user_id = v_user AND society_id = v_society AND is_active) THEN
    RAISE EXCEPTION 'You already look after this society.' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM public.society_access_requests WHERE user_id = v_user AND created_at > now() - interval '1 day') >= 3 THEN
    RAISE EXCEPTION 'You have asked several times today. Please try again tomorrow.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.society_access_requests(user_id, society_id, name, area, city, pincode, contact_name, position, phone)
  VALUES (v_user, v_society, CASE WHEN v_society IS NULL THEN v_name END, CASE WHEN v_society IS NULL THEN trim(p_area) END, CASE WHEN v_society IS NULL THEN trim(p_city) END,
    CASE WHEN v_society IS NULL THEN p_pincode END, trim(p_contact_name), trim(p_position), p_phone) RETURNING id INTO v_id;
  PERFORM public.tt_alert_staff('societies.manage', 'society.access_requested', 'Society admin request: ' || v_name, trim(p_contact_name) || ' asks to manage ' || v_name || '. Check who they are, then approve or reject.',
    '/admin/societies', 'society_access_requests', v_id, 'society.access:' || v_id);
  PERFORM public.tt_audit('society.access_requested', 'society_access_requests', v_id, jsonb_build_object('society', v_name));
  RETURN v_id;
END $$;

-- Requests waiting for our team, with the account's email. `known` is a society
-- already in our list with the same name and pincode: approving uses it.
CREATE FUNCTION public.society_access_waiting() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.has_permission('societies.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'contact_name', r.contact_name, 'position', r.position, 'phone', r.phone, 'email', u.email, 'created_at', r.created_at,
      'name', coalesce(s.name, r.name), 'area', coalesce(s.area, r.area), 'city', coalesce(s.city, r.city), 'pincode', coalesce(s.pincode, r.pincode), 'is_new', s.id IS NULL,
      'admins', (SELECT count(*) FROM public.society_admins a WHERE a.society_id = s.id AND a.is_active)) ORDER BY r.created_at), '[]'::jsonb)
    FROM public.society_access_requests r JOIN auth.users u ON u.id = r.user_id
    LEFT JOIN LATERAL (SELECT x.* FROM public.society x WHERE x.id = r.society_id OR (r.society_id IS NULL AND lower(trim(x.name)) = lower(r.name) AND x.pincode = r.pincode) ORDER BY x.is_active DESC LIMIT 1) s ON true
    WHERE r.status = 'pending');
END $$;

CREATE FUNCTION public.decide_society_access(p_request_id uuid, p_approve boolean, p_reason text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.society_access_requests%ROWTYPE; s public.society%ROWTYPE; v_email text; v_name text; v_id uuid;
BEGIN
  IF NOT public.has_permission('societies.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.society_access_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found.' USING ERRCODE = 'P0001'; END IF;
  IF r.status <> 'pending' THEN RAISE EXCEPTION 'This request has already been answered.' USING ERRCODE = 'P0001'; END IF;
  IF NOT coalesce(p_approve, false) THEN
    IF length(trim(coalesce(p_reason, ''))) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'Give a reason (3 to 300 characters). They will see it.' USING ERRCODE = 'P0001'; END IF;
    UPDATE public.society_access_requests SET status = 'rejected', reason = trim(p_reason), decided_at = now(), decided_by = auth.uid() WHERE id = r.id;
    v_name := coalesce(r.name, (SELECT name FROM public.society WHERE id = r.society_id));
    PERFORM public.tt_notify(r.user_id, 'society.access_rejected', 'Society access not approved', v_name || ': ' || trim(p_reason), '/not-society', 'society_access_requests', r.id, 'society.access_rejected:' || r.id);
    PERFORM public.tt_audit('society.access_rejected', 'society_access_requests', r.id, jsonb_build_object('user_id', r.user_id, 'reason', trim(p_reason)));
    RETURN;
  END IF;
  SELECT * INTO s FROM public.society x WHERE x.id = r.society_id OR (r.society_id IS NULL AND lower(trim(x.name)) = lower(r.name) AND x.pincode = r.pincode) ORDER BY x.is_active DESC LIMIT 1;
  IF s.id IS NULL THEN
    v_id := public.save_society(NULL, r.name, r.area, r.city, r.pincode, NULL, true);
    SELECT * INTO s FROM public.society WHERE id = v_id;
  ELSIF NOT s.is_active THEN
    RAISE EXCEPTION '% is switched off. Switch it on below, then approve.', s.name USING ERRCODE = 'P0001';
  END IF;
  SELECT email INTO v_email FROM auth.users WHERE id = r.user_id;
  UPDATE public.society_access_requests SET status = 'approved', society_id = s.id, decided_at = now(), decided_by = auth.uid() WHERE id = r.id;
  PERFORM public.set_society_admin(s.id, v_email, true);
END $$;

-- Added by email instead of through the request: the request is answered too.
CREATE FUNCTION public.tt_society_access_done() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  UPDATE public.society_access_requests SET status = 'approved', decided_at = now(), decided_by = auth.uid()
  WHERE user_id = NEW.user_id AND status = 'pending' AND (society_id = NEW.society_id
    OR (society_id IS NULL AND EXISTS (SELECT 1 FROM public.society s WHERE s.id = NEW.society_id AND lower(trim(s.name)) = lower(society_access_requests.name))));
  RETURN NULL;
END $$;
CREATE TRIGGER trg_society_access_done AFTER INSERT OR UPDATE OF is_active ON public.society_admins FOR EACH ROW WHEN (NEW.is_active) EXECUTE FUNCTION public.tt_society_access_done();

REVOKE ALL ON FUNCTION public.tt_society_access_done() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.request_society_access(uuid, text, text, text, text, text, text, text), public.society_access_waiting(), public.decide_society_access(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_society_access(uuid, text, text, text, text, text, text, text), public.society_access_waiting(), public.decide_society_access(uuid, boolean, text) TO authenticated, service_role;
