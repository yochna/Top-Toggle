-- A society admin adds a Pro they trust with the complete verification: contact,
-- work, area, photo ID and every required check, before sending the link.
--
-- The Pro still makes their own account and enters their own UPI ID, and the
-- society admin still approves at the end. What is filled in here is used only
-- if the person who joins opened the private link (or has the confirmed email)
-- and kept the same name and phone number. Otherwise the checks start empty, as
-- they do today. Nothing existing changes; society_add_pro stays for the
-- website that is live now.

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
  ADD COLUMN experience_years smallint CHECK (experience_years BETWEEN 0 AND 60),
  ADD COLUMN base_area text CHECK (length(base_area) <= 120),
  ADD COLUMN base_pincode text CHECK (base_pincode ~ '^[1-9][0-9]{5}$'),
  -- What the admin checked: {"phone": "Called on Monday", ...}
  ADD COLUMN checks jsonb NOT NULL DEFAULT '{}',
  -- Set when every required check was filled in and the Pro had agreed.
  ADD COLUMN verified_at timestamptz;

CREATE TABLE public.society_invite_documents (
  storage_path text PRIMARY KEY,
  invite_id uuid NOT NULL REFERENCES public.society_invites(id) ON DELETE CASCADE,
  kind public.pro_document_kind NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL
);
CREATE INDEX society_invite_documents_invite ON public.society_invite_documents(invite_id);
ALTER TABLE public.society_invite_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.society_invite_documents FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Files: a society admin may add to their own society's folder. Once the Pro has
-- joined, whoever may see that Pro's documents may open them.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.society_can_view_file(p_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.pro_documents d JOIN public.pros p ON p.id = d.pro_id WHERE d.storage_path = p_name AND public.society_can_view_pro(p.user_id));
$$;
CREATE POLICY p_pro_documents_added ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'pro-documents' AND public.society_can_view_file(name));
CREATE POLICY p_pro_documents_society_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'pro-documents' AND public.is_society_admin(public.tt_path_uuid(name, 1))
    AND public.storage_room_left('pro-documents', public.tt_path_uuid(name, 1)::text, 1000));

-- ---------------------------------------------------------------------------
-- Adding the Pro
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.society_add_verified_pro(p_society_id uuid, p_name text, p_phone text, p_email text, p_skills uuid[], p_experience_years integer,
  p_area text, p_pincode text, p_documents jsonb, p_checks jsonb, p_agreed boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'storage' AS $$
DECLARE v_token uuid; v_id uuid; d record; o record; v_missing text;
BEGIN
  IF NOT public.is_society_admin(p_society_id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_agreed IS NOT TRUE THEN RAISE EXCEPTION 'Ask the Pro first, then tick that they agreed.' USING ERRCODE = 'P0001'; END IF;
  IF p_experience_years IS NULL OR p_experience_years NOT BETWEEN 0 AND 60 THEN RAISE EXCEPTION 'Enter their years of work.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_area, ''))) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Enter the area they live in.' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(p_pincode, '') !~ '^[1-9][0-9]{5}$' THEN RAISE EXCEPTION 'Enter their 6-digit pincode.' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(p_checks) IS DISTINCT FROM 'object' OR jsonb_typeof(p_documents) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'The form is incomplete.' USING ERRCODE = 'P0001'; END IF;
  SELECT string_agg(i.label, ', ' ORDER BY i.display_order) INTO v_missing FROM public.verification_items i
  WHERE i.is_active AND i.is_required AND length(trim(coalesce(p_checks->>i.key, ''))) < 3;
  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'Still to check: %.', v_missing USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each_text(p_checks) c WHERE length(c.value) > 500) THEN RAISE EXCEPTION 'Keep each note under 500 characters.' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_array_length(p_documents) > 5 THEN RAISE EXCEPTION 'Add up to 5 documents.' USING ERRCODE = 'P0001'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_documents) x WHERE x->>'kind' = 'id_proof') THEN RAISE EXCEPTION 'Add their photo ID.' USING ERRCODE = 'P0001'; END IF;

  v_token := public.society_add_pro(p_society_id, p_name, p_phone, p_email, NULL, p_skills);
  SELECT id INTO v_id FROM public.society_invites WHERE token = v_token;
  FOR d IN SELECT x->>'kind' AS kind, x->>'path' AS path FROM jsonb_array_elements(p_documents) x LOOP
    IF d.kind IS NULL OR d.kind NOT IN ('id_proof', 'address_proof', 'certificate', 'other') THEN RAISE EXCEPTION 'Choose the document type.' USING ERRCODE = 'P0001'; END IF;
    -- Their own upload, in this society's folder, not used for anybody else.
    SELECT * INTO o FROM storage.objects so WHERE so.bucket_id = 'pro-documents' AND so.name = d.path AND public.tt_path_uuid(so.name, 1) = p_society_id AND coalesce(so.owner_id, so.owner::text) = auth.uid()::text;
    IF NOT FOUND OR EXISTS (SELECT 1 FROM public.pro_documents WHERE storage_path = d.path) OR EXISTS (SELECT 1 FROM public.society_invite_documents WHERE storage_path = d.path) THEN
      RAISE EXCEPTION 'Upload not found. Choose the file again.' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.society_invite_documents(storage_path, invite_id, kind, mime_type, size_bytes)
    VALUES (d.path, v_id, d.kind::public.pro_document_kind, coalesce(o.metadata->>'mimetype', 'application/octet-stream'), greatest(coalesce((o.metadata->>'size')::integer, 1), 1));
  END LOOP;
  UPDATE public.society_invites SET experience_years = p_experience_years, base_area = trim(p_area), base_pincode = p_pincode, verified_at = now(),
    checks = (SELECT coalesce(jsonb_object_agg(i.key, trim(p_checks->>i.key)), '{}') FROM public.verification_items i WHERE i.is_active AND length(trim(coalesce(p_checks->>i.key, ''))) >= 3)
  WHERE id = v_id;
  PERFORM public.tt_audit('society_pro.added_verified', 'society', p_society_id, jsonb_build_object('invite_id', v_id, 'documents', jsonb_array_length(p_documents), 'pro_agreed', true));
  RETURN v_token;
END $$;

-- Whether what the admin filled in is about this Pro. A phone number alone proves
-- nothing, because anybody can type one.
CREATE FUNCTION public.tt_invite_fits(i public.society_invites, p public.pros) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT i.verified_at IS NOT NULL AND i.phone = p.phone AND lower(regexp_replace(trim(i.name), '\s+', ' ', 'g')) = lower(regexp_replace(trim(p.full_name), '\s+', ' ', 'g'))
    AND i.invited_by IS DISTINCT FROM p.user_id
    AND EXISTS (SELECT 1 FROM public.society_admins a WHERE a.society_id = i.society_id AND a.user_id = i.invited_by AND a.is_active)
    AND (i.claimed_by = p.user_id OR (i.claimed_by IS NULL AND i.email = (SELECT u.email::citext FROM auth.users u WHERE u.id = p.user_id AND u.email_confirmed_at IS NOT NULL)));
$$;
CREATE FUNCTION public.tt_attach_invite_files(p_invite_id uuid, p_pro_id uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  INSERT INTO public.pro_documents(pro_id, kind, storage_path, mime_type, size_bytes)
  SELECT p_pro_id, d.kind, d.storage_path, d.mime_type, d.size_bytes FROM public.society_invite_documents d WHERE d.invite_id = p_invite_id ON CONFLICT (storage_path) DO NOTHING;
$$;

-- The link: the rest of the form is filled in, and the photo ID is there once they have a profile.
SELECT public.tt_patch('public.open_society_invite',
  'DECLARE i public.society_invites%ROWTYPE;', 'DECLARE v_pro public.pros%ROWTYPE; i public.society_invites%ROWTYPE;',
  'UPDATE public.society_invites SET claimed_by = auth.uid() WHERE id = i.id;', 'UPDATE public.society_invites SET claimed_by = auth.uid() WHERE id = i.id RETURNING * INTO i;',
  '  RETURN jsonb_build_object(', '  SELECT * INTO v_pro FROM public.pros WHERE user_id = auth.uid();
  IF FOUND AND v_pro.status IN (''draft'', ''rejected'', ''pending'', ''approved'') AND public.tt_invite_fits(i, v_pro) THEN PERFORM public.tt_attach_invite_files(i.id, v_pro.id); END IF;
  RETURN jsonb_build_object(''verified'', i.verified_at IS NOT NULL, ''experience_years'', i.experience_years, ''base_area'', i.base_area, ''base_pincode'', i.base_pincode, ');

SELECT public.tt_patch('public.apply_to_society',
  'v_email citext; v_invited boolean;', 'v_email citext; v_invited boolean; i public.society_invites%ROWTYPE; v_checked boolean;',
  '  IF NOT EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = p.id AND kind = ''id_proof''', '  SELECT x.* INTO i FROM public.society_invites x WHERE x.society_id = s.id AND x.state = ''open'' AND public.tt_invite_fits(x, p) ORDER BY x.created_at DESC LIMIT 1;
  v_checked := FOUND;
  IF v_checked THEN PERFORM public.tt_attach_invite_files(i.id, p.id); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pro_documents WHERE pro_id = p.id AND kind = ''id_proof''',
  '  PERFORM public.tt_notify_society(s.id, ''society.applied'', ''New Pro to check: '' || p.full_name, ''Look at their documents and complete the checklist.'',', '  IF v_checked THEN
    -- The admin did these before sending the link. Approving is still their decision.
    UPDATE public.pro_documents d SET state = ''verified'', reviewed_at = i.verified_at, reviewed_by = i.invited_by
    FROM public.society_invite_documents x WHERE x.invite_id = i.id AND d.storage_path = x.storage_path AND d.pro_id = p.id AND d.state = ''pending'';
    INSERT INTO public.society_pro_checks(membership_id, item_key, state, note, checked_by, checked_at)
    SELECT m.id, c.key, ''verified'', c.value, i.invited_by, i.verified_at FROM jsonb_each_text(i.checks) c JOIN public.verification_items v ON v.key = c.key AND v.is_active;
    PERFORM public.tt_society_event(m.id, ''prechecked'', NULL);
  END IF;
  PERFORM public.tt_notify_society(s.id, ''society.applied'', CASE WHEN v_checked THEN p.full_name || '' has joined'' ELSE ''New Pro to check: '' || p.full_name END,
    CASE WHEN v_checked THEN ''Your checks are saved. Call them to make sure the account is theirs, then approve.'' ELSE ''Look at their documents and complete the checklist.'' END,');

SELECT public.tt_patch('public.society_overview', '''token'', token)', '''token'', token, ''verified'', verified_at IS NOT NULL)');

-- Before approval, a new name or number means the person has to be looked at
-- again. (After approval, tt_recheck_societies already does this.)
CREATE FUNCTION public.tt_recheck_waiting() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m record;
BEGIN
  FOR m IN SELECT s.id FROM public.society_pros s WHERE s.pro_id = NEW.id AND s.status = 'pending' AND EXISTS (SELECT 1 FROM public.society_pro_checks c WHERE c.membership_id = s.id AND c.item_key IN ('identity_document', 'photo_match', 'phone')) LOOP
    DELETE FROM public.society_pro_checks WHERE membership_id = m.id AND item_key IN ('identity_document', 'photo_match', 'phone');
    PERFORM public.tt_society_event(m.id, 'back_to_pending', 'The Pro changed their name or phone number');
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_pro_recheck_waiting AFTER UPDATE OF full_name, phone ON public.pros FOR EACH ROW
  WHEN (OLD.status <> 'approved' AND (OLD.full_name IS DISTINCT FROM NEW.full_name OR OLD.phone IS DISTINCT FROM NEW.phone)) EXECUTE FUNCTION public.tt_recheck_waiting();

-- ID files that no longer belong to anybody: the link was removed, declined or
-- ran out, or the form was never sent. The daily job deletes them.
CREATE FUNCTION public.society_unused_files() RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'storage' AS $$
  SELECT o.name FROM storage.objects o JOIN public.society s ON s.id = public.tt_path_uuid(o.name, 1)
  WHERE o.bucket_id = 'pro-documents' AND NOT EXISTS (SELECT 1 FROM public.pro_documents d WHERE d.storage_path = o.name)
    AND CASE WHEN EXISTS (SELECT 1 FROM public.society_invite_documents x WHERE x.storage_path = o.name)
      THEN NOT EXISTS (SELECT 1 FROM public.society_invite_documents x JOIN public.society_invites i ON i.id = x.invite_id WHERE x.storage_path = o.name AND i.state = 'open' AND i.created_at > now() - interval '30 days')
      ELSE o.created_at < now() - interval '1 day' END
  LIMIT 200;
$$;

REVOKE ALL ON FUNCTION public.society_can_view_file(text), public.society_add_verified_pro(uuid, text, text, text, uuid[], integer, text, text, jsonb, jsonb, boolean),
  public.tt_invite_fits(public.society_invites, public.pros), public.tt_attach_invite_files(uuid, uuid), public.tt_recheck_waiting(), public.society_unused_files() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.society_can_view_file(text), public.society_add_verified_pro(uuid, text, text, text, uuid[], integer, text, text, jsonb, jsonb, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.society_unused_files() TO service_role;
DROP FUNCTION public.tt_patch(regproc, text[]);
