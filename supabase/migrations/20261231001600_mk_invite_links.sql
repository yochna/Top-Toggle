-- A society admin adds a plumber or electrician they trust, and sends them a
-- personal link. The Pro's form opens filled in and goes back to that society.
--
-- Nothing about approval changes. Being added is not being approved: the Pro
-- still makes their own account, agrees, and uploads their own photo ID, and the
-- society admin still completes every required check before any job.
-- Adds three columns and two functions. The website that is live now keeps
-- using the old society_invite_pro.

CREATE FUNCTION public.tt_patch(p_fn regproc, VARIADIC p_pairs text[]) RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v text := pg_get_functiondef(p_fn); i integer;
BEGIN
  FOR i IN 1 .. cardinality(p_pairs) BY 2 LOOP
    IF position(p_pairs[i] IN v) = 0 THEN RAISE EXCEPTION '% does not contain: %', p_fn, p_pairs[i]; END IF;
    v := replace(v, p_pairs[i], p_pairs[i + 1]);
  END LOOP;
  EXECUTE v;
END $$;

ALTER TABLE public.society_invites
  ADD COLUMN skills uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN token uuid NOT NULL DEFAULT gen_random_uuid(),
  -- The Pro who opened the link. Nobody else can use it after that.
  ADD COLUMN claimed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX society_invites_token ON public.society_invites(token);
CREATE INDEX society_invites_claimed ON public.society_invites(claimed_by) WHERE claimed_by IS NOT NULL;

SELECT public.tt_patch('public.apply_to_society', '(phone = p.phone OR email = v_email)', '(phone = p.phone OR email = v_email OR claimed_by = p.user_id)');
SELECT public.tt_patch('public.my_societies', '(i.phone = me.phone OR i.email = me.login)', '(i.phone = me.phone OR i.email = me.login OR i.claimed_by = me.user_id)',
  'jsonb_agg(jsonb_build_object(''society_id'', s.id, ''name'', s.name, ''area'', s.area))', 'jsonb_agg(DISTINCT jsonb_build_object(''society_id'', s.id, ''name'', s.name, ''area'', s.area))');
SELECT public.tt_patch('public.decline_society_invite', '(i.phone = p.phone OR ', '(i.phone = p.phone OR i.claimed_by = p.user_id OR ');
SELECT public.tt_patch('public.society_overview', '''phone'', phone, ''created_at'', created_at)', '''phone'', phone, ''created_at'', created_at, ''token'', token)');

-- Same rules as before, plus the trades. Returns the link's token.
CREATE FUNCTION public.society_add_pro(p_society_id uuid, p_name text, p_phone text, p_email text, p_note text, p_skills uuid[]) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_id uuid; v_token uuid;
BEGIN
  IF NOT public.is_society_admin(p_society_id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF coalesce(cardinality(p_skills), 0) NOT BETWEEN 1 AND 20 OR EXISTS (SELECT 1 FROM unnest(p_skills) k WHERE NOT EXISTS (SELECT 1 FROM public.service_categories c WHERE c.id = k AND c.is_active)) THEN
    RAISE EXCEPTION 'Choose what work they do.' USING ERRCODE = 'P0001';
  END IF;
  v_id := public.society_invite_pro(p_society_id, p_name, p_phone, p_email, p_note);
  UPDATE public.society_invites SET skills = p_skills WHERE id = v_id RETURNING token INTO v_token;
  RETURN v_token;
END $$;

-- What the link shows to whoever is signed in. Once they have a Pro profile, the
-- link is theirs. NULL for a link that is used, removed, older than 30 days or
-- somebody else's, without saying which.
CREATE FUNCTION public.open_society_invite(p_token uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE i public.society_invites%ROWTYPE; s public.society%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO i FROM public.society_invites WHERE token = p_token AND state = 'open' AND created_at > now() - interval '30 days' AND (claimed_by IS NULL OR claimed_by = auth.uid()) FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO s FROM public.society WHERE id = i.society_id AND is_active;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF i.claimed_by IS NULL AND EXISTS (SELECT 1 FROM public.pros WHERE user_id = auth.uid()) THEN
    UPDATE public.society_invites SET claimed_by = auth.uid() WHERE id = i.id;
  END IF;
  RETURN jsonb_build_object('society_id', s.id, 'society', s.name, 'area', s.area, 'pincode', s.pincode, 'name', i.name, 'phone', i.phone, 'skills', to_jsonb(i.skills));
END $$;

REVOKE ALL ON FUNCTION public.society_add_pro(uuid, text, text, text, text, uuid[]), public.open_society_invite(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.society_add_pro(uuid, text, text, text, text, uuid[]), public.open_society_invite(uuid) TO authenticated, service_role;
DROP FUNCTION public.tt_patch(regproc, text[]);
