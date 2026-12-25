-- Society-approved Pros.
--
-- A society has one or more society admins. They check a Pro against a list and
-- approve them for that society. Only a Pro with a complete, approved society
-- check can be given a job. A society admin sees their own society and nothing
-- else, and is never staff or a Pro.
--
-- Reuses the old public.society table. Rows already in it are switched off until
-- our own team switches them on.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.society
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS pincode text CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS updated_by uuid,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE public.society_admins (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  society_id uuid NOT NULL REFERENCES public.society(id) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT true,
  added_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, society_id)
);

-- What has to be checked before a Pro can be approved. Our team can change it.
CREATE TABLE public.verification_items (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]{3,40}$'),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 3 AND 80),
  help text NOT NULL DEFAULT '' CHECK (length(help) <= 300),
  is_required boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  -- About safety or identity: without it a Pro can't start even a visit that was already promised.
  is_critical boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 100
);
INSERT INTO public.verification_items(key, label, help, display_order) VALUES
  ('identity_document', 'Identity document', 'Open the photo ID and check that it is readable and in date.', 10),
  ('photo_match', 'Photo and identity match', 'The person, their profile photo and the photo ID are the same.', 20),
  ('phone', 'Phone number', 'Call the number, and speak to the Pro on it.', 30),
  ('address_society', 'Address and link to the society', 'Where they live, and how they are connected to this society.', 40),
  ('experience', 'Work experience', 'Ask where they have worked, and check what they tell you.', 50),
  ('reference', 'Reference or resident confirmation', 'A resident or earlier employer who can speak for their work.', 60),
  ('skill', 'Skills and services', 'They can do the services listed on their profile.', 70);
UPDATE public.verification_items SET is_critical = true WHERE key IN ('identity_document', 'photo_match');

CREATE TABLE public.society_pros (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.society(id) ON DELETE RESTRICT,
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended', 'revoked')),
  added_by_admin boolean NOT NULL DEFAULT false,
  applied_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  reason text,
  admin_notes text CHECK (length(admin_notes) <= 2000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Was approved, and something not serious is being checked again: no new
  -- jobs, but visits already promised go on.
  recheck_since timestamptz,
  UNIQUE (society_id, pro_id),
  CHECK (recheck_since IS NULL OR status = 'pending'),
  CHECK (status = 'pending' OR decided_at IS NOT NULL)
);
CREATE INDEX society_pros_pro ON public.society_pros(pro_id) WHERE status = 'approved';

CREATE TABLE public.society_pro_checks (
  membership_id uuid NOT NULL REFERENCES public.society_pros(id) ON DELETE CASCADE,
  item_key text NOT NULL REFERENCES public.verification_items(key),
  state public.review_state NOT NULL DEFAULT 'pending',
  note text CHECK (length(note) <= 500),
  checked_by uuid,
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (membership_id, item_key)
);

CREATE TABLE public.society_pro_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL REFERENCES public.society_pros(id) ON DELETE CASCADE,
  event text NOT NULL,
  note text,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX society_pro_events_membership ON public.society_pro_events(membership_id, created_at DESC);
CREATE TRIGGER trg_society_pro_events_fixed BEFORE UPDATE ON public.society_pro_events
  FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

-- A society admin can add a Pro by phone or email. The Pro still has to accept,
-- so nobody can open a stranger's documents by typing their number.
CREATE TABLE public.society_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.society(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
  phone text NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email citext,
  note text CHECK (length(note) <= 500),
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'accepted', 'declined', 'cancelled')),
  invited_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);
CREATE UNIQUE INDEX society_invites_open ON public.society_invites(society_id, phone) WHERE state = 'open';

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['society', 'society_admins', 'verification_items', 'society_pros', 'society_pro_checks', 'society_pro_events', 'society_invites'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;
-- Names and places only. The rest of these tables is read through functions.
GRANT SELECT (id, name, area, city, pincode, is_active) ON public.society TO authenticated;
CREATE POLICY p_society_read ON public.society FOR SELECT TO authenticated USING (is_active OR public.is_staff());
-- Staff filter jobs by society. Who decided, reasons and notes stay behind the functions below.
GRANT SELECT (pro_id, society_id, status) ON public.society_pros TO authenticated;
CREATE POLICY p_society_pros_staff ON public.society_pros FOR SELECT TO authenticated USING (public.has_permission('pros.view'));
GRANT SELECT ON public.verification_items TO authenticated;
CREATE POLICY p_verification_items_read ON public.verification_items FOR SELECT TO authenticated USING (public.has_permission('pros.view') OR public.has_permission('societies.manage'));

INSERT INTO public.permissions(key, description) VALUES
  ('societies.manage', 'Add societies, choose their admins and set the verification checklist')
ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO public.role_permissions(role_id, permission_key)
SELECT id, 'societies.manage' FROM public.roles WHERE key = 'super_admin' ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Who is who
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.is_society_admin(p_society_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.society_admins a JOIN public.society s ON s.id = a.society_id
    WHERE a.user_id = auth.uid() AND a.society_id = p_society_id AND a.is_active AND s.is_active);
$$;

-- Society admin, staff and Pro are three separate accounts.
CREATE FUNCTION public.tt_society_admin_alone() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_TABLE_NAME = 'society_admins' THEN
    IF NEW.is_active AND (EXISTS (SELECT 1 FROM public.pros WHERE user_id = NEW.user_id AND status <> 'deactivated')
        OR EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = NEW.user_id AND is_active)) THEN
      RAISE EXCEPTION 'This account is already a Pro or on our team. A society admin needs a separate account.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM public.society_admins WHERE user_id = NEW.user_id AND is_active) THEN
    RAISE EXCEPTION 'This account is a society admin. Use a separate account.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_society_admin_alone BEFORE INSERT OR UPDATE ON public.society_admins FOR EACH ROW EXECUTE FUNCTION public.tt_society_admin_alone();
CREATE TRIGGER trg_society_admin_alone BEFORE INSERT ON public.pros FOR EACH ROW EXECUTE FUNCTION public.tt_society_admin_alone();
CREATE TRIGGER trg_society_admin_alone_back BEFORE UPDATE OF status ON public.pros FOR EACH ROW
  WHEN (OLD.status = 'deactivated' AND NEW.status <> 'deactivated') EXECUTE FUNCTION public.tt_society_admin_alone();
CREATE TRIGGER trg_society_admin_alone BEFORE INSERT OR UPDATE OF is_active ON public.staff_members FOR EACH ROW WHEN (NEW.is_active) EXECUTE FUNCTION public.tt_society_admin_alone();

-- Required checks that are not done yet for one membership.
CREATE FUNCTION public.tt_missing_checks(p_membership_id uuid) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(array_agg(i.label ORDER BY i.display_order), '{}') FROM public.verification_items i
  LEFT JOIN public.society_pro_checks c ON c.membership_id = p_membership_id AND c.item_key = i.key
  WHERE i.is_active AND i.is_required AND c.state IS DISTINCT FROM 'verified';
$$;

-- The one rule every booking function uses: is this Pro cleared by this society
-- (or by any society, for an address that isn't in one)?
CREATE FUNCTION public.tt_pro_cleared(p_pro_id uuid, p_society_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.society_pros m JOIN public.society s ON s.id = m.society_id AND s.is_active JOIN public.pros p ON p.id = m.pro_id
    WHERE m.pro_id = p_pro_id AND m.status = 'approved' AND p.status = 'approved'
      AND (p_society_id IS NULL OR m.society_id = p_society_id)
      AND public.tt_missing_checks(m.id) = '{}'
      AND EXISTS (SELECT 1 FROM public.pro_documents d WHERE d.pro_id = p.id AND d.kind = 'id_proof' AND d.state = 'verified'));
$$;

-- May this Pro start a visit they were already given? NULL when they may,
-- otherwise why not. A check that is merely new or being repeated doesn't stop
-- the visit. A failed check, a missing safety check, a lost approval, a missing
-- photo ID or a paused account does.
CREATE FUNCTION public.tt_visit_concern(p_pro_id uuid, p_society_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH m AS (SELECT m.id FROM public.society_pros m JOIN public.society s ON s.id = m.society_id AND s.is_active
             WHERE m.pro_id = p_pro_id AND (m.status = 'approved' OR m.recheck_since IS NOT NULL) AND (p_society_id IS NULL OR m.society_id = p_society_id))
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM public.pros WHERE id = p_pro_id AND status = 'approved') THEN 'account not active'
    WHEN NOT EXISTS (SELECT 1 FROM m) THEN 'no society approval'
    WHEN NOT EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = p_pro_id AND kind = 'id_proof' AND state = 'verified') THEN 'no accepted photo ID'
    WHEN NOT EXISTS (SELECT 1 FROM m WHERE NOT EXISTS (SELECT 1 FROM public.verification_items i LEFT JOIN public.society_pro_checks c ON c.membership_id = m.id AND c.item_key = i.key
        WHERE i.is_active AND i.is_required AND (c.state = 'rejected' OR (i.is_critical AND c.state IS DISTINCT FROM 'verified')))) THEN 'a safety check is open or failed' END;
$$;

CREATE FUNCTION public.tt_society_event(p_membership_id uuid, p_event text, p_note text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  INSERT INTO public.society_pro_events(membership_id, event, note, actor_id) VALUES (p_membership_id, p_event, nullif(trim(p_note), ''), auth.uid());
$$;

CREATE FUNCTION public.tt_notify_society(p_society_id uuid, p_event text, p_title text, p_body text, p_link text, p_entity_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE u uuid;
BEGIN
  FOR u IN SELECT user_id FROM public.society_admins WHERE society_id = p_society_id AND is_active LOOP
    PERFORM public.tt_notify(u, p_event, p_title, p_body, p_link, 'society_pros', p_entity_id,
      p_event || ':' || p_entity_id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Our team: societies, their admins, the checklist
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.save_society(p_id uuid, p_name text, p_area text, p_city text, p_pincode text, p_address text, p_active boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_id uuid; v_old public.society%ROWTYPE;
BEGIN
  IF NOT public.has_permission('societies.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(p_name, ''))) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Enter the society''s name.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_area, ''))) < 2 OR length(trim(coalesce(p_city, ''))) < 2 THEN RAISE EXCEPTION 'Enter the area and city.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(p_pincode, '') !~ '^[1-9][0-9]{5}$' THEN RAISE EXCEPTION 'Enter a valid 6-digit pincode.' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public.society WHERE lower(trim(name)) = lower(trim(p_name)) AND pincode = p_pincode AND id IS DISTINCT FROM p_id) THEN
    RAISE EXCEPTION 'That society is already in the list.' USING ERRCODE = 'P0001';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.society(name, area, city, pincode, address, is_active, created_by)
    VALUES (trim(p_name), trim(p_area), trim(p_city), p_pincode, nullif(trim(p_address), ''), coalesce(p_active, true), auth.uid()) RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_old FROM public.society WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Society not found.' USING ERRCODE = 'P0001'; END IF;
    UPDATE public.society SET name = trim(p_name), area = trim(p_area), city = trim(p_city), pincode = p_pincode,
      address = nullif(trim(p_address), ''), is_active = coalesce(p_active, true), updated_at = now(), updated_by = auth.uid() WHERE id = p_id RETURNING id INTO v_id;
  END IF;
  PERFORM public.tt_audit('society.saved', 'society', v_id, jsonb_build_object('name', trim(p_name), 'was_active', v_old.is_active, 'active', coalesce(p_active, true)));
  RETURN v_id;
END $$;

CREATE FUNCTION public.set_society_admin(p_society_id uuid, p_email text, p_active boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_user uuid; v_name text;
BEGIN
  IF NOT public.has_permission('societies.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT name INTO v_name FROM public.society WHERE id = p_society_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Society not found.' USING ERRCODE = 'P0001'; END IF;
  SELECT u.id INTO v_user FROM auth.users u WHERE lower(u.email) = lower(trim(p_email)) AND u.email_confirmed_at IS NOT NULL;
  IF v_user IS NULL THEN RAISE EXCEPTION 'No confirmed account uses that email. Ask them to sign up on the website first.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(p_active, false) THEN
    INSERT INTO public.society_admins(user_id, society_id, added_by) VALUES (v_user, p_society_id, auth.uid())
    ON CONFLICT (user_id, society_id) DO UPDATE SET is_active = true, added_by = auth.uid();
    PERFORM public.tt_notify(v_user, 'society.admin_added', 'You are now an admin for ' || v_name, 'You can check and approve the Pros who work in your society.',
      '/society', 'society', p_society_id, 'society.admin:' || p_society_id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  ELSE
    UPDATE public.society_admins SET is_active = false WHERE user_id = v_user AND society_id = p_society_id;
  END IF;
  PERFORM public.tt_audit(CASE WHEN p_active THEN 'society.admin_added' ELSE 'society.admin_removed' END, 'society', p_society_id, jsonb_build_object('user_id', v_user));
END $$;

CREATE FUNCTION public.save_verification_item(p_key text, p_label text, p_help text, p_required boolean, p_active boolean, p_order integer, p_critical boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_key text := p_key; v_paused integer := 0; v_held text[]; v_going text[]; m record;
BEGIN
  IF NOT public.has_permission('societies.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(p_label, ''))) NOT BETWEEN 3 AND 80 THEN RAISE EXCEPTION 'Give the check a name (3 to 80 characters).' USING ERRCODE = 'P0001'; END IF;
  IF p_key IS NULL THEN
    v_key := left(trim(BOTH '_' FROM regexp_replace(lower(p_label), '[^a-z]+', '_', 'g')), 30);
    IF length(v_key) < 3 OR EXISTS (SELECT 1 FROM public.verification_items WHERE key = v_key) THEN
      RAISE EXCEPTION 'Choose a different name for this check.' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.verification_items(key, label, help, is_required, is_active, is_critical, display_order)
    VALUES (v_key, trim(p_label), trim(coalesce(p_help, '')), coalesce(p_required, true), coalesce(p_active, true), coalesce(p_critical, false), coalesce(p_order, 100));
  ELSE
    -- The photo ID is not optional: booking functions check it as well.
    IF p_key = 'identity_document' AND NOT (coalesce(p_required, true) AND coalesce(p_active, true)) THEN
      RAISE EXCEPTION 'The identity document is always required.' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.verification_items SET label = trim(p_label), help = trim(coalesce(p_help, '')), is_required = coalesce(p_required, true),
      is_active = coalesce(p_active, true), is_critical = coalesce(p_critical, false) OR key = 'identity_document', display_order = coalesce(p_order, display_order) WHERE key = p_key;
    IF NOT FOUND THEN RAISE EXCEPTION 'Check not found.' USING ERRCODE = 'P0001'; END IF;
  END IF;
  -- Approved Pros who haven't passed this check get no new jobs from now on.
  -- Nothing is cancelled: their promised visits go on, or wait if the check is about safety.
  IF coalesce(p_required, true) AND coalesce(p_active, true) THEN
    FOR m IN SELECT x.id, x.pro_id, x.society_id FROM public.society_pros x LEFT JOIN public.society_pro_checks c ON c.membership_id = x.id AND c.item_key = v_key
        WHERE x.status = 'approved' AND c.state IS DISTINCT FROM 'verified' ORDER BY x.id LOOP
      v_paused := v_paused + 1;
      PERFORM public.tt_society_event(m.id, 'new_check', trim(p_label) || CASE WHEN p_critical THEN ' (safety check: promised visits wait)' ELSE ' (promised visits go on)' END);
    END LOOP;
    IF v_paused > 0 THEN
      FOR m IN SELECT DISTINCT x.society_id FROM public.society_pros x LEFT JOIN public.society_pro_checks c ON c.membership_id = x.id AND c.item_key = v_key
          WHERE x.status = 'approved' AND c.state IS DISTINCT FROM 'verified' LOOP
        PERFORM public.tt_notify_society(m.society_id, 'society.new_check', 'New check: ' || trim(p_label), 'Your approved Pros get no new jobs until you have done it.', '/society', m.society_id);
      END LOOP;
      SELECT array_agg(b.reference ORDER BY b.reference) FILTER (WHERE public.tt_visit_concern(b.pro_id, b.society_id) IS NOT NULL),
             array_agg(b.reference ORDER BY b.reference) FILTER (WHERE public.tt_visit_concern(b.pro_id, b.society_id) IS NULL) INTO v_held, v_going
      FROM public.bookings b WHERE b.status = 'assigned' AND b.flow = 2 AND NOT public.tt_pro_cleared(b.pro_id, b.society_id);
      IF v_held IS NOT NULL THEN
        PERFORM public.tt_alert_staff('bookings.assign', 'verification.visits_held', cardinality(v_held) || ' promised visit' || CASE WHEN cardinality(v_held) = 1 THEN '' ELSE 's' END || ' on hold',
          'Their Pros must pass "' || trim(p_label) || '" first: ' || array_to_string(v_held[1:10], ', ') || '. Get the check done, or choose another Pro.', '/admin/jobs', 'verification_items', NULL,
          'visits_held:' || v_key || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
      END IF;
    END IF;
  END IF;
  PERFORM public.tt_audit('verification_item.saved', 'verification_items', NULL, jsonb_build_object('key', v_key, 'required', p_required, 'active', p_active, 'critical', p_critical,
    'pros_paused', v_paused, 'visits_held', coalesce(to_jsonb(v_held), '[]'), 'visits_going_on', coalesce(to_jsonb(v_going), '[]')));
END $$;

-- ---------------------------------------------------------------------------
-- 4. The Pro's side
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.apply_to_society(p_society_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.pros%ROWTYPE; s public.society%ROWTYPE; m public.society_pros%ROWTYPE; v_email citext; v_invited boolean;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Create your Pro profile first.' USING ERRCODE = 'P0001'; END IF;
  IF p.status IN ('suspended', 'deactivated') THEN RAISE EXCEPTION 'Your Pro account is %. Contact support.', p.status USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO s FROM public.society WHERE id = p_society_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose a society from the list.' USING ERRCODE = 'P0001'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = p.id AND kind = 'id_proof' AND state <> 'rejected') THEN
    RAISE EXCEPTION 'Upload a photo ID first.' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO m FROM public.society_pros WHERE society_id = s.id AND pro_id = p.id FOR UPDATE;
  IF m.status IN ('pending', 'approved') THEN RAISE EXCEPTION 'You have already applied to this society.' USING ERRCODE = 'P0001'; END IF;
  IF m.status IN ('suspended', 'revoked') THEN RAISE EXCEPTION 'This society has %. Speak to the society''s office.', CASE m.status WHEN 'suspended' THEN 'paused your approval' ELSE 'withdrawn your approval' END USING ERRCODE = 'P0001'; END IF;
  IF m.id IS NULL AND (SELECT count(*) FROM public.society_pros WHERE pro_id = p.id) >= 10 THEN RAISE EXCEPTION 'You can apply to up to 10 societies.' USING ERRCODE = 'P0001'; END IF;
  SELECT email INTO v_email FROM auth.users WHERE id = p.user_id AND email_confirmed_at IS NOT NULL;
  UPDATE public.society_invites SET state = 'accepted', closed_at = now() WHERE society_id = s.id AND state = 'open' AND (phone = p.phone OR email = v_email);
  v_invited := FOUND;
  IF m.id IS NULL THEN
    INSERT INTO public.society_pros(society_id, pro_id, added_by_admin) VALUES (s.id, p.id, v_invited) RETURNING * INTO m;
  ELSE
    -- Applying again starts the checks again.
    DELETE FROM public.society_pro_checks WHERE membership_id = m.id;
    UPDATE public.society_pros SET status = 'pending', applied_at = now(), decided_at = NULL, decided_by = NULL, reason = NULL, updated_at = now() WHERE id = m.id;
  END IF;
  PERFORM public.tt_society_event(m.id, CASE WHEN v_invited THEN 'accepted_invite' ELSE 'applied' END, NULL);
  PERFORM public.tt_notify_society(s.id, 'society.applied', 'New Pro to check: ' || p.full_name, 'Look at their documents and complete the checklist.', '/society/pros/' || m.id, m.id);
  PERFORM public.tt_audit('society_pro.applied', 'society_pros', m.id, jsonb_build_object('society_id', s.id, 'pro_id', p.id, 'invited', v_invited));
  RETURN m.id;
END $$;

-- The Pro's own standing with each society, and invitations waiting for them.
CREATE FUNCTION public.my_societies() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH me AS (SELECT p.*, (SELECT email FROM auth.users u WHERE u.id = p.user_id AND u.email_confirmed_at IS NOT NULL)::citext AS login FROM public.pros p WHERE p.user_id = auth.uid())
  SELECT jsonb_build_object(
    'cleared', coalesce((SELECT public.tt_pro_cleared(me.id, NULL) FROM me), false),
    'memberships', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'society_id', s.id, 'name', s.name, 'area', s.area, 'city', s.city, 'status', m.status, 'reason', m.reason,
        'applied_at', m.applied_at, 'decided_at', m.decided_at, 'left', to_jsonb(public.tt_missing_checks(m.id))) ORDER BY m.applied_at DESC), '[]'::jsonb)
      FROM me JOIN public.society_pros m ON m.pro_id = me.id JOIN public.society s ON s.id = m.society_id),
    'invites', (SELECT coalesce(jsonb_agg(jsonb_build_object('society_id', s.id, 'name', s.name, 'area', s.area)), '[]'::jsonb)
      FROM me JOIN public.society_invites i ON i.state = 'open' AND (i.phone = me.phone OR i.email = me.login) JOIN public.society s ON s.id = i.society_id AND s.is_active));
$$;

CREATE FUNCTION public.decline_society_invite(p_society_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  UPDATE public.society_invites i SET state = 'declined', closed_at = now() FROM public.pros p
  WHERE p.user_id = auth.uid() AND i.society_id = p_society_id AND i.state = 'open'
    AND (i.phone = p.phone OR i.email = (SELECT u.email::citext FROM auth.users u WHERE u.id = p.user_id AND u.email_confirmed_at IS NOT NULL));
  IF NOT FOUND THEN RAISE EXCEPTION 'That invitation is no longer open.' USING ERRCODE = 'P0001'; END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 5. The society admin's side
-- ---------------------------------------------------------------------------
-- Society admin of that society, or our own staff who verify Pros. Never the Pro.
CREATE FUNCTION public.can_review_membership(p_membership_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.society_pros m JOIN public.pros p ON p.id = m.pro_id
    WHERE m.id = p_membership_id AND p.user_id <> auth.uid() AND (public.is_society_admin(m.society_id) OR public.has_permission('pros.approve')));
$$;
-- May the caller open this Pro's documents as a society admin?
CREATE FUNCTION public.society_can_view_pro(p_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT p_user_id <> auth.uid() AND EXISTS (SELECT 1 FROM public.pros p JOIN public.society_pros m ON m.pro_id = p.id
    WHERE p.user_id = p_user_id AND m.status IN ('pending', 'approved', 'suspended') AND public.is_society_admin(m.society_id));
$$;
CREATE POLICY p_pro_documents_society ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'pro-documents' AND public.society_can_view_pro(public.tt_path_uuid(name, 1)));

CREATE FUNCTION public.society_invite_pro(p_society_id uuid, p_name text, p_phone text, p_email text, p_note text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_id uuid; v_user uuid; v_email citext := nullif(trim(coalesce(p_email, '')), ''); v_name text;
BEGIN
  IF NOT public.is_society_admin(p_society_id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(p_name, ''))) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Enter the Pro''s name.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(p_phone, '') !~ '^\+[1-9][0-9]{7,14}$' THEN RAISE EXCEPTION 'Enter a valid phone number.' USING ERRCODE = 'P0001'; END IF;
  IF v_email IS NOT NULL AND v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Enter a valid email address.' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.society_invites WHERE society_id = p_society_id AND created_at > now() - interval '1 day') >= 50 THEN
    RAISE EXCEPTION 'You can add up to 50 Pros a day.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.society_invites(society_id, name, phone, email, note, invited_by) VALUES (p_society_id, trim(p_name), p_phone, v_email, nullif(trim(p_note), ''), auth.uid())
  ON CONFLICT (society_id, phone) WHERE state = 'open' DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'You have already added this phone number.' USING ERRCODE = 'P0001'; END IF;
  SELECT name INTO v_name FROM public.society WHERE id = p_society_id;
  -- The caller isn't told whether an account exists.
  FOR v_user IN SELECT p.user_id FROM public.pros p JOIN auth.users u ON u.id = p.user_id WHERE p.phone = p_phone OR (v_email IS NOT NULL AND u.email = v_email AND u.email_confirmed_at IS NOT NULL) LOOP
    PERFORM public.tt_notify(v_user, 'society.invited', v_name || ' wants to approve you', 'Accept to let the society check your details.', '/pro/society', 'society', p_society_id, 'society.invited:' || v_id);
  END LOOP;
  PERFORM public.tt_audit('society_pro.invited', 'society', p_society_id, jsonb_build_object('invite_id', v_id));
  RETURN v_id;
END $$;

CREATE FUNCTION public.society_cancel_invite(p_invite_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  UPDATE public.society_invites SET state = 'cancelled', closed_at = now() WHERE id = p_invite_id AND state = 'open' AND public.is_society_admin(society_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'That invitation is no longer open.' USING ERRCODE = 'P0001'; END IF;
END $$;

CREATE FUNCTION public.society_set_check(p_membership_id uuid, p_item text, p_state public.review_state, p_note text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m public.society_pros%ROWTYPE; v_label text; v_note text := nullif(trim(coalesce(p_note, '')), ''); v_serious boolean; v_jobs text[]; v_name text;
BEGIN
  IF NOT public.can_review_membership(p_membership_id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO m FROM public.society_pros WHERE id = p_membership_id FOR UPDATE;
  IF m.status NOT IN ('pending', 'approved') THEN RAISE EXCEPTION 'This application is %.', m.status USING ERRCODE = 'P0001'; END IF;
  SELECT label, is_critical INTO v_label, v_serious FROM public.verification_items WHERE key = p_item AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'That check is no longer used.' USING ERRCODE = 'P0001'; END IF;
  IF p_state = 'rejected' AND length(coalesce(v_note, '')) < 3 THEN RAISE EXCEPTION 'Say what is wrong.' USING ERRCODE = 'P0001'; END IF;
  IF p_item = 'identity_document' AND p_state = 'verified'
     AND NOT EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = m.pro_id AND kind = 'id_proof' AND state = 'verified') THEN
    RAISE EXCEPTION 'Open the photo ID and accept it first.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.society_pro_checks(membership_id, item_key, state, note, checked_by) VALUES (m.id, p_item, p_state, v_note, auth.uid())
  ON CONFLICT (membership_id, item_key) DO UPDATE SET state = EXCLUDED.state, note = EXCLUDED.note, checked_by = EXCLUDED.checked_by, checked_at = now();
  PERFORM public.tt_society_event(m.id, 'check_' || p_state::text, concat_ws(': ', v_label, v_note));
  PERFORM public.tt_audit('society_pro.check', 'society_pros', m.id, jsonb_build_object('item', p_item, 'state', p_state, 'note', v_note));
  -- An approved Pro whose check no longer holds is not approved any more.
  IF m.status = 'approved' AND public.tt_missing_checks(m.id) <> '{}' THEN
    -- A failed check, or one about safety or identity, is serious: the visits
    -- they were promised go to another Pro. Anything else only stops new jobs.
    v_serious := v_serious OR p_state = 'rejected';
    UPDATE public.society_pros SET status = 'pending', decided_at = NULL, decided_by = NULL, reason = v_note, updated_at = now(),
      recheck_since = CASE WHEN v_serious THEN NULL ELSE now() END WHERE id = m.id;
    PERFORM public.tt_society_event(m.id, 'back_to_pending', v_label || ' needs checking again. ' || CASE WHEN v_serious THEN 'Promised visits go to another Pro.' ELSE 'Promised visits go on.' END);
    SELECT array_agg(reference ORDER BY reference) INTO v_jobs FROM public.bookings WHERE pro_id = m.pro_id AND status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval');
    IF v_jobs IS NOT NULL THEN
      SELECT full_name INTO v_name FROM public.pros WHERE id = m.pro_id;
      PERFORM public.tt_alert_staff('pros.approve', 'verification.recheck', v_name || CASE WHEN v_serious THEN ': check failed, look at their jobs' ELSE ' is being checked again' END,
        v_label || coalesce(': ' || v_note, '') || '. Jobs: ' || array_to_string(v_jobs, ', ') || CASE WHEN v_serious THEN '. Suspend them if it isn''t safe.' ELSE '. They keep these visits but get no new ones.' END,
        '/admin/pros/' || m.pro_id, 'pros', m.pro_id, 'recheck:' || m.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
    END IF;
    PERFORM public.tt_audit('verification.decision', 'society_pros', m.id, jsonb_build_object('pro_id', m.pro_id, 'item', p_item, 'serious', v_serious, 'jobs', coalesce(to_jsonb(v_jobs), '[]')));
    IF v_serious THEN PERFORM public.tt_release_pro_jobs(m.pro_id, 'society approval ended', true); END IF;
  END IF;
END $$;

CREATE FUNCTION public.society_save_notes(p_membership_id uuid, p_notes text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.can_review_membership(p_membership_id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(coalesce(p_notes, '')) > 2000 THEN RAISE EXCEPTION 'Keep the notes under 2000 characters.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.society_pros SET admin_notes = nullif(trim(p_notes), ''), updated_at = now() WHERE id = p_membership_id;
  PERFORM public.tt_audit('society_pro.notes', 'society_pros', p_membership_id, '{}');
END $$;

CREATE FUNCTION public.society_decide(p_membership_id uuid, p_action text, p_reason text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m public.society_pros%ROWTYPE; p public.pros%ROWTYPE; v_to text; v_note text := nullif(trim(coalesce(p_reason, '')), ''); v_missing text[]; v_name text;
BEGIN
  IF NOT public.can_review_membership(p_membership_id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  -- Same lock order as review_pro and assign_booking: the Pro first.
  SELECT * INTO p FROM public.pros WHERE id = (SELECT pro_id FROM public.society_pros WHERE id = p_membership_id) FOR UPDATE;
  SELECT * INTO m FROM public.society_pros WHERE id = p_membership_id FOR UPDATE;
  SELECT name INTO v_name FROM public.society WHERE id = m.society_id;
  v_to := CASE
    WHEN p_action = 'approve' AND m.status = 'pending' THEN 'approved'
    WHEN p_action = 'reject' AND m.status = 'pending' THEN 'rejected'
    WHEN p_action = 'suspend' AND m.status = 'approved' THEN 'suspended'
    WHEN p_action = 'reinstate' AND m.status = 'suspended' THEN 'approved'
    WHEN p_action = 'revoke' AND m.status IN ('approved', 'suspended') THEN 'revoked'
    -- After a revoked approval, everything is checked again.
    WHEN p_action = 'reopen' AND m.status = 'revoked' THEN 'pending' END;
  IF v_to IS NULL THEN RAISE EXCEPTION 'That is not possible while the approval is %.', m.status USING ERRCODE = 'P0001'; END IF;
  IF v_to IN ('rejected', 'suspended', 'revoked') AND length(coalesce(v_note, '')) < 3 THEN RAISE EXCEPTION 'Give a reason. The Pro will see it.' USING ERRCODE = 'P0001'; END IF;
  IF v_to = 'approved' THEN
    IF p.status NOT IN ('pending', 'approved') THEN
      RAISE EXCEPTION '%', CASE p.status WHEN 'draft' THEN 'This Pro has not finished their profile yet.' WHEN 'rejected' THEN 'This Pro has to correct their details and send them again.' ELSE 'Tap & Toggle has paused this Pro''s account.' END USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = p.id AND kind = 'id_proof' AND state = 'verified') THEN
      RAISE EXCEPTION 'Open the photo ID and accept it first.' USING ERRCODE = 'P0001';
    END IF;
    v_missing := public.tt_missing_checks(m.id);
    IF v_missing <> '{}' THEN RAISE EXCEPTION 'Still to check: %.', array_to_string(v_missing, ', ') USING ERRCODE = 'P0001'; END IF;
  ELSIF v_to IN ('suspended', 'revoked') AND EXISTS (SELECT 1 FROM public.bookings WHERE pro_id = p.id AND status IN ('on_the_way', 'arrived', 'in_progress', 'awaiting_approval')) THEN
    RAISE EXCEPTION 'This Pro has a job in progress. Contact Tap & Toggle so they can move it first.' USING ERRCODE = 'P0001';
  END IF;
  IF v_to = 'pending' THEN DELETE FROM public.society_pro_checks WHERE membership_id = m.id; END IF;
  UPDATE public.society_pros SET status = v_to, recheck_since = NULL, reason = v_note, decided_at = CASE WHEN v_to = 'pending' THEN NULL ELSE now() END,
    decided_by = CASE WHEN v_to = 'pending' THEN NULL ELSE auth.uid() END, updated_at = now() WHERE id = m.id;
  -- The society's approval is the final one.
  IF v_to = 'approved' AND p.status = 'pending' THEN
    UPDATE public.pros SET status = 'approved', approved_at = now(), approved_by = auth.uid(), status_note = NULL WHERE id = p.id;
  END IF;
  PERFORM public.tt_society_event(m.id, p_action, v_note);
  IF v_to IN ('suspended', 'revoked') THEN PERFORM public.tt_release_pro_jobs(p.id, 'society approval ended', true); END IF;
  PERFORM public.tt_notify(p.user_id, 'society.' || v_to, CASE v_to WHEN 'approved' THEN v_name || ' has approved you' WHEN 'rejected' THEN v_name || ' did not approve your application'
      WHEN 'suspended' THEN v_name || ' has paused your approval' WHEN 'revoked' THEN v_name || ' has withdrawn your approval' ELSE v_name || ' is checking your details again' END,
    coalesce(v_note, CASE WHEN v_to = 'approved' THEN 'Turn on "Taking jobs" so our team can give you work.' ELSE 'Open your Pro page for details.' END),
    '/pro/society', 'society_pros', m.id, 'society.' || v_to || ':' || m.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  PERFORM public.tt_audit('society_pro.' || p_action, 'society_pros', m.id, jsonb_build_object('society_id', m.society_id, 'pro_id', p.id, 'from', m.status, 'to', v_to, 'reason', v_note));
END $$;

-- Reads. Every one checks who is asking.
CREATE FUNCTION public.society_overview(p_society_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.is_society_admin(p_society_id) OR public.has_permission('pros.view')) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'counts', (SELECT coalesce(jsonb_object_agg(status, n), '{}'::jsonb) FROM (SELECT status, count(*) AS n FROM public.society_pros WHERE society_id = p_society_id GROUP BY status) x),
    'jobs', (SELECT jsonb_build_object('active', count(*) FILTER (WHERE status NOT IN ('closed', 'cancelled')), 'completed', count(*) FILTER (WHERE status = 'closed'),
        'completed_30d', count(*) FILTER (WHERE status = 'closed' AND closed_at > now() - interval '30 days'))
      FROM public.bookings WHERE society_id = p_society_id),
    'pros', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', p.full_name, 'photo_path', p.photo_path, 'status', m.status, 'applied_at', m.applied_at, 'decided_at', m.decided_at,
        'added_by_admin', m.added_by_admin, 'account_status', p.status, 'cleared', m.status = 'approved' AND public.tt_pro_cleared(p.id, m.society_id),
        'left', cardinality(public.tt_missing_checks(m.id)), 'skills', (SELECT coalesce(jsonb_agg(c.name ORDER BY c.display_order), '[]'::jsonb) FROM public.pro_skills k JOIN public.service_categories c ON c.id = k.category_id WHERE k.pro_id = p.id),
        'jobs', (SELECT count(*) FROM public.bookings b WHERE b.pro_id = p.id AND b.society_id = m.society_id AND b.status = 'closed'), 'rating', p.rating_avg)
        ORDER BY (m.status = 'pending') DESC, m.applied_at DESC), '[]'::jsonb)
      FROM public.society_pros m JOIN public.pros p ON p.id = m.pro_id WHERE m.society_id = p_society_id),
    'invites', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'phone', phone, 'created_at', created_at) ORDER BY created_at DESC), '[]'::jsonb)
      FROM public.society_invites WHERE society_id = p_society_id AND state = 'open'),
    'activity', (SELECT coalesce(jsonb_agg(x), '[]'::jsonb) FROM (SELECT e.id, e.membership_id, p.full_name AS pro, e.event, e.note, e.created_at, a.full_name AS actor
      FROM public.society_pro_events e JOIN public.society_pros m ON m.id = e.membership_id JOIN public.pros p ON p.id = m.pro_id LEFT JOIN public.profiles a ON a.id = e.actor_id
      WHERE m.society_id = p_society_id ORDER BY e.created_at DESC LIMIT 30) x));
END $$;

CREATE FUNCTION public.society_pro_detail(p_membership_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m public.society_pros%ROWTYPE;
BEGIN
  IF NOT public.can_review_membership(p_membership_id) THEN RETURN NULL; END IF;
  SELECT * INTO m FROM public.society_pros WHERE id = p_membership_id;
  RETURN (SELECT jsonb_build_object('id', m.id, 'society_id', m.society_id, 'society', s.name, 'status', m.status, 'reason', m.reason, 'notes', m.admin_notes, 'applied_at', m.applied_at, 'decided_at', m.decided_at,
      'added_by_admin', m.added_by_admin, 'cleared', m.status = 'approved' AND public.tt_pro_cleared(p.id, m.society_id),
      'pro', jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone, 'photo_path', p.photo_path, 'bio', p.bio, 'experience_years', p.experience_years, 'area', p.base_area, 'pincode', p.base_pincode,
        'status', p.status, 'taking_jobs', p.availability = 'available', 'rating', p.rating_avg, 'ratings', p.rating_count,
        'skills', (SELECT coalesce(jsonb_agg(c.name ORDER BY c.display_order), '[]'::jsonb) FROM public.pro_skills k JOIN public.service_categories c ON c.id = k.category_id WHERE k.pro_id = p.id)),
      'documents', CASE WHEN m.status IN ('rejected', 'revoked') AND NOT public.has_permission('pros.approve') THEN '[]'::jsonb ELSE
        (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'state', d.state, 'note', d.review_note, 'created_at', d.created_at) ORDER BY d.created_at DESC), '[]'::jsonb) FROM public.pro_documents d WHERE d.pro_id = p.id) END,
      'checks', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', i.key, 'label', i.label, 'help', i.help, 'required', i.is_required, 'state', coalesce(c.state::text, 'pending'), 'note', c.note, 'checked_at', c.checked_at, 'checked_by', a.full_name) ORDER BY i.display_order), '[]'::jsonb)
        FROM public.verification_items i LEFT JOIN public.society_pro_checks c ON c.membership_id = m.id AND c.item_key = i.key LEFT JOIN public.profiles a ON a.id = c.checked_by WHERE i.is_active),
      'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'event', e.event, 'note', e.note, 'created_at', e.created_at, 'actor', a.full_name) ORDER BY e.created_at DESC), '[]'::jsonb)
        FROM public.society_pro_events e LEFT JOIN public.profiles a ON a.id = e.actor_id WHERE e.membership_id = m.id),
      -- Work done in this society only, without the customer's name, phone or flat.
      'jobs', (SELECT coalesce(jsonb_agg(x), '[]'::jsonb) FROM (SELECT b.reference, c.name AS service, b.status, b.preferred_start, b.closed_at, r.rating
        FROM public.bookings b JOIN public.service_categories c ON c.id = b.category_id LEFT JOIN public.reviews r ON r.booking_id = b.id
        WHERE b.pro_id = p.id AND b.society_id = m.society_id ORDER BY b.preferred_start DESC LIMIT 50) x))
    FROM public.pros p, public.society s WHERE p.id = m.pro_id AND s.id = m.society_id);
END $$;

-- A one-minute link needs the path, and opening an ID is written down.
CREATE FUNCTION public.society_open_document(p_document_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_path text; v_user uuid;
BEGIN
  SELECT d.storage_path, p.user_id INTO v_path, v_user FROM public.pro_documents d JOIN public.pros p ON p.id = d.pro_id WHERE d.id = p_document_id;
  IF NOT coalesce(public.society_can_view_pro(v_user), false) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  PERFORM public.tt_audit('viewed.pro_document', 'pro_documents', p_document_id, '{"by": "society admin"}');
  RETURN v_path;
END $$;

-- For our team.
CREATE FUNCTION public.society_admin_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.has_permission('societies.manage') OR public.has_permission('pros.view')) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'area', s.area, 'city', s.city, 'pincode', s.pincode, 'address', s.address, 'is_active', s.is_active,
      'approved', (SELECT count(*) FROM public.society_pros m WHERE m.society_id = s.id AND m.status = 'approved'),
      'pending', (SELECT count(*) FROM public.society_pros m WHERE m.society_id = s.id AND m.status = 'pending'),
      'jobs', (SELECT count(*) FROM public.bookings b WHERE b.society_id = s.id),
      'admins', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', p.full_name, 'email', u.email) ORDER BY u.email), '[]'::jsonb) FROM public.society_admins a JOIN auth.users u ON u.id = a.user_id LEFT JOIN public.profiles p ON p.id = a.user_id WHERE a.society_id = s.id AND a.is_active))
    ORDER BY s.is_active DESC, s.name), '[]'::jsonb) FROM public.society s);
END $$;
CREATE FUNCTION public.pro_societies(p_pro_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.has_permission('pros.view') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object('cleared', public.tt_pro_cleared(p_pro_id, NULL), 'memberships', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', s.name, 'status', m.status, 'reason', m.reason,
    'decided_at', m.decided_at, 'left', to_jsonb(public.tt_missing_checks(m.id))) ORDER BY m.applied_at DESC), '[]'::jsonb) FROM public.society_pros m JOIN public.society s ON s.id = m.society_id WHERE m.pro_id = p_pro_id));
END $$;

-- A new name, phone, photo or ID sends the Pro back for a check. The societies
-- that approved them have to look at the changed parts again as well.
CREATE FUNCTION public.tt_recheck_societies() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m record; v_phone boolean := TG_ARGV[0] = 'phone';
BEGIN
  FOR m IN UPDATE public.society_pros SET status = 'pending', decided_at = NULL, decided_by = NULL, reason = CASE WHEN v_phone THEN 'Phone number changed' ELSE 'Details changed' END, updated_at = now(),
             recheck_since = CASE WHEN v_phone THEN now() END
           WHERE pro_id = NEW.id AND status = 'approved' RETURNING id, society_id LOOP
    DELETE FROM public.society_pro_checks WHERE membership_id = m.id AND item_key = ANY (CASE WHEN v_phone THEN ARRAY['phone'] ELSE ARRAY['identity_document', 'photo_match', 'phone'] END);
    PERFORM public.tt_society_event(m.id, 'back_to_pending', CASE WHEN v_phone THEN 'The Pro changed their phone number' ELSE 'The Pro''s details or ID changed' END);
    PERFORM public.tt_notify_society(m.society_id, 'society.recheck', NEW.full_name || ' needs checking again', CASE WHEN v_phone THEN 'Their phone number changed. Call the new one.' ELSE 'Their details or ID changed.' END, '/society/pros/' || m.id, m.id);
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_pro_recheck_societies AFTER UPDATE OF status ON public.pros FOR EACH ROW
  WHEN (OLD.status = 'approved' AND NEW.status IN ('pending', 'rejected')) EXECUTE FUNCTION public.tt_recheck_societies();
CREATE TRIGGER trg_pro_recheck_phone AFTER UPDATE OF phone ON public.pros FOR EACH ROW
  WHEN (OLD.phone IS DISTINCT FROM NEW.phone AND OLD.status = 'approved' AND NEW.status = 'approved') EXECUTE FUNCTION public.tt_recheck_societies('phone');

-- ---------------------------------------------------------------------------
-- 6. Existing functions that change
-- ---------------------------------------------------------------------------
-- Changes a function by replacing exact text, and stops if the text isn't there.
CREATE FUNCTION public.tt_patch(p_fn regproc, VARIADIC p_pairs text[]) RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v text := pg_get_functiondef(p_fn); i integer;
BEGIN
  FOR i IN 1 .. cardinality(p_pairs) BY 2 LOOP
    IF position(p_pairs[i] IN v) = 0 THEN RAISE EXCEPTION '% does not contain: %', p_fn, p_pairs[i]; END IF;
    v := replace(v, p_pairs[i], p_pairs[i + 1]);
  END LOOP;
  EXECUTE v;
END $$;

-- A society admin can accept or refuse the documents of their own applicants.
SELECT public.tt_patch('public.review_pro_document',
  'IF NOT public.has_permission(''pros.approve'') THEN RAISE EXCEPTION ''not allowed'' USING ERRCODE = ''42501''; END IF;',
  'IF NOT (public.has_permission(''pros.approve'') OR EXISTS (SELECT 1 FROM public.pro_documents x JOIN public.pros y ON y.id = x.pro_id WHERE x.id = p_document_id AND public.society_can_view_pro(y.user_id))) THEN
    RAISE EXCEPTION ''not allowed'' USING ERRCODE = ''42501'';
  END IF;');
-- A new number has to be called again, so it can't change in the middle of a job.
SELECT public.tt_patch('public.save_pro_profile',
  '  INSERT INTO public.pros(user_id', '  IF v_old.id IS NOT NULL AND v_old.phone IS DISTINCT FROM p_phone AND public.tt_pro_has_active_job(v_old.id) THEN
    RAISE EXCEPTION ''You have a job right now, so your phone number can''''t change here. Lost your number? Ask our team to change it from your Profile page.'' USING ERRCODE = ''P0001'';
  END IF;

  INSERT INTO public.pros(user_id');
-- The one way to change a number in the middle of a job: the Pro asks, and our
-- team checks it is really them before anything changes.
CREATE TABLE public.pro_phone_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE CASCADE,
  old_phone text NOT NULL,
  new_phone text NOT NULL CHECK (new_phone ~ '^\+[1-9][0-9]{7,14}$'),
  reason text NOT NULL CHECK (length(reason) BETWEEN 5 AND 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  note text CHECK (length(note) <= 500),
  CHECK (status = 'pending' OR (decided_at IS NOT NULL AND note IS NOT NULL))
);
CREATE UNIQUE INDEX pro_phone_changes_one_open ON public.pro_phone_changes(pro_id) WHERE status = 'pending';
ALTER TABLE public.pro_phone_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pro_phone_changes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pro_phone_changes TO service_role;
GRANT SELECT ON public.pro_phone_changes TO authenticated;
CREATE POLICY p_pro_phone_changes_read ON public.pro_phone_changes FOR SELECT TO authenticated USING (pro_id = public.current_pro_id() OR public.has_permission('pros.approve'));

CREATE FUNCTION public.request_phone_change(p_phone text, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.pros%ROWTYPE; v_id uuid;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND OR p.status <> 'approved' THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF coalesce(p_phone, '') !~ '^\+[1-9][0-9]{7,14}$' THEN RAISE EXCEPTION 'Enter a valid phone number.' USING ERRCODE = 'P0001'; END IF;
  IF p_phone = p.phone THEN RAISE EXCEPTION 'That is already your number.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 5 THEN RAISE EXCEPTION 'Say why you need to change it now.' USING ERRCODE = 'P0001'; END IF;
  IF NOT public.tt_pro_has_active_job(p.id) THEN RAISE EXCEPTION 'You have no job right now, so you can change the number in your profile.' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.pro_phone_changes WHERE pro_id = p.id AND created_at > now() - interval '1 day') >= 3 THEN RAISE EXCEPTION 'Too many requests today. Please call our team.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.pro_phone_changes(pro_id, old_phone, new_phone, reason) VALUES (p.id, p.phone, p_phone, left(trim(p_reason), 300)) RETURNING id INTO v_id;
  PERFORM public.tt_alert_staff('pros.approve', 'pro.phone_change', p.full_name || ' wants to change their number during a job', 'Check it is really them before you accept it.', '/admin/pros/' || p.id, 'pros', p.id, 'phone_change:' || v_id);
  PERFORM public.tt_audit('pro.phone_change_requested', 'pros', p.id, jsonb_build_object('request_id', v_id));
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'You have already asked. Our team will call you.' USING ERRCODE = 'P0001';
END $$;

CREATE FUNCTION public.decide_phone_change(p_id uuid, p_approve boolean, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.pro_phone_changes%ROWTYPE; p public.pros%ROWTYPE; v_note text := trim(coalesce(p_note, '')); j record;
BEGIN
  IF NOT public.has_permission('pros.approve') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.pros WHERE id = (SELECT pro_id FROM public.pro_phone_changes WHERE id = p_id) FOR UPDATE;
  SELECT * INTO c FROM public.pro_phone_changes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found.' USING ERRCODE = 'P0001'; END IF;
  IF p.user_id = auth.uid() THEN RAISE EXCEPTION 'You cannot decide on your own account.' USING ERRCODE = '42501'; END IF;
  IF c.status <> 'pending' THEN RAISE EXCEPTION 'This request has already been decided.' USING ERRCODE = 'P0001'; END IF;
  IF length(v_note) < 10 THEN RAISE EXCEPTION '%', CASE WHEN p_approve THEN 'Write how you checked that it is really them (at least 10 characters).' ELSE 'Say why. The Pro will see it.' END USING ERRCODE = 'P0001'; END IF;
  IF p_approve AND (p.status <> 'approved' OR p.phone <> c.old_phone) THEN RAISE EXCEPTION 'This Pro''s details have changed since. Decline this and ask them again.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.pro_phone_changes SET status = CASE WHEN p_approve THEN 'approved' ELSE 'declined' END, decided_at = now(), decided_by = auth.uid(), note = v_note WHERE id = c.id;
  IF p_approve THEN
    -- The society still has to call the new number before they get new jobs.
    UPDATE public.pros SET phone = c.new_phone WHERE id = p.id;
    FOR j IN SELECT id, reference FROM public.bookings WHERE pro_id = p.id AND status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval') LOOP
      PERFORM public.tt_notify_booking(j.id, 'booking.pro_phone', j.reference || ': your Pro has a new number', 'Use the number shown on your booking. Our team has checked it.', true, false, false);
    END LOOP;
  END IF;
  PERFORM public.tt_notify(p.user_id, 'pro.phone_change_' || CASE WHEN p_approve THEN 'approved' ELSE 'declined' END, CASE WHEN p_approve THEN 'Your phone number was changed' ELSE 'Your phone number was not changed' END,
    CASE WHEN p_approve THEN 'Finish your current jobs as planned. Your society will call the new number before you get new ones.' ELSE v_note END, '/pro/profile', 'pros', p.id, 'phone_change_decided:' || c.id);
  PERFORM public.tt_audit('pro.phone_change_' || CASE WHEN p_approve THEN 'approved' ELSE 'declined' END, 'pros', p.id, jsonb_build_object('request_id', c.id, 'note', v_note));
END $$;

SELECT public.tt_patch('public.review_pro',
  'You are verified. Welcome aboard!', 'Your account is approved',
  'Go on duty to start seeing jobs near you.', 'You can take jobs once a society has approved you too.');
SELECT public.tt_patch('public.my_context',
  '''phone_verified'', p.phone_verified_at IS NOT NULL)', '''phone_verified'', p.phone_verified_at IS NOT NULL, ''avatar_path'', p.avatar_path)',
  '''addresses'',', '''societies'', (SELECT coalesce(jsonb_agg(jsonb_build_object(''id'', s.id, ''name'', s.name) ORDER BY s.name), ''[]''::jsonb)
      FROM public.society_admins a JOIN public.society s ON s.id = a.society_id AND s.is_active WHERE a.user_id = auth.uid() AND a.is_active),
    ''addresses'',');

-- Staff can't record money on a job they booked themselves, just as they can't refund it.
SELECT public.tt_patch('public.tt_no_self_dealing', 'WHEN ''refunds'' THEN', 'WHEN ''payment_transactions'' THEN (SELECT booking_id FROM public.payments WHERE id = (to_jsonb(NEW)->>''payment_id'')::uuid)
    WHEN ''refunds'' THEN');
CREATE TRIGGER trg_no_self_dealing BEFORE INSERT ON public.payment_transactions FOR EACH ROW EXECUTE FUNCTION public.tt_no_self_dealing();

-- Where a booking is. Added here because the society functions above read it.
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS society_id uuid REFERENCES public.society(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS bookings_society ON public.bookings(society_id, preferred_start DESC) WHERE society_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 7. Who can call what
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.tt_expose(VARIADIC p_names text[]) RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (p_names) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
-- New functions are open to everyone until this runs: internal ones are closed to all but the service.
CREATE FUNCTION public.tt_seal() RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'tt\_%'
      AND p.proname NOT IN ('tt_price_for', 'tt_tz', 'tt_local_ts', 'tt_path_uuid')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
      AND (p.proacl IS NULL OR has_function_privilege('authenticated', p.oid, 'EXECUTE')) AND p.prosecdef LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.tt_patch(regproc, text[]), public.tt_expose(text[]), public.tt_seal() FROM PUBLIC, anon, authenticated;
SELECT public.tt_seal();
SELECT public.tt_expose('request_phone_change', 'decide_phone_change', 'is_society_admin', 'save_society', 'set_society_admin', 'save_verification_item', 'apply_to_society', 'my_societies', 'decline_society_invite',
  'can_review_membership', 'society_can_view_pro', 'society_invite_pro', 'society_cancel_invite', 'society_set_check', 'society_save_notes', 'society_decide',
  'society_overview', 'society_pro_detail', 'society_open_document', 'society_admin_list', 'pro_societies');
