-- =============================================================================
-- Tap & Toggle v2 — Phase 2: keep roster rows and access in sync.
--
--  * Adding a resident/technician whose email or phone already belongs to a
--    VERIFIED account links it immediately (no re-login needed).
--  * Marking a resident 'former' or a technician inactive removes the
--    corresponding role once no other active roster row justifies it; a
--    membership with no roles left becomes inactive.
-- =============================================================================

-- Verified account (if any) for an email/phone pair.
CREATE OR REPLACE FUNCTION public.tt_verified_user_for(p_email citext, p_phone text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id FROM auth.users u
  WHERE (p_email IS NOT NULL AND u.email_confirmed_at IS NOT NULL AND lower(u.email) = lower(p_email::text))
     OR (p_phone IS NOT NULL AND u.phone_confirmed_at IS NOT NULL AND '+' || ltrim(u.phone, '+') = p_phone)
  ORDER BY (p_email IS NOT NULL AND lower(u.email) = lower(p_email::text)) DESC
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.tt_verified_user_for(citext, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_roster_autolink()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid;
  v_member uuid;
BEGIN
  IF NEW.member_id IS NOT NULL THEN
    -- Already linked: (re)activation restores the role.
    IF TG_OP = 'UPDATE' THEN
      IF TG_TABLE_NAME = 'apartment_residents' THEN
        IF NEW.status = 'active' AND OLD.status <> 'active' THEN
          PERFORM public.tt_grant_role(NEW.society_id, (SELECT user_id FROM public.society_members WHERE id = NEW.member_id), 'resident');
        END IF;
      ELSIF NEW.is_active AND NEW.deleted_at IS NULL AND (NOT OLD.is_active OR OLD.deleted_at IS NOT NULL) THEN
        PERFORM public.tt_grant_role(NEW.society_id, (SELECT user_id FROM public.society_members WHERE id = NEW.member_id), 'technician');
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  -- PL/pgSQL does not short-circuit record field access: branch per table.
  IF TG_TABLE_NAME = 'apartment_residents' THEN
    IF NEW.status <> 'active' THEN RETURN NEW; END IF;
    v_user := public.tt_verified_user_for(NEW.email, NEW.phone);
    IF v_user IS NOT NULL THEN
      NEW.member_id := public.tt_grant_role(NEW.society_id, v_user, 'resident');
    END IF;
  ELSE
    IF NOT NEW.is_active OR NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
    v_user := public.tt_verified_user_for(NEW.email, NEW.phone);
    IF v_user IS NOT NULL THEN
      SELECT id INTO v_member FROM public.society_members WHERE society_id = NEW.society_id AND user_id = v_user;
      -- One technician profile per member.
      IF v_member IS NULL OR NOT EXISTS (SELECT 1 FROM public.technicians t WHERE t.member_id = v_member AND t.id <> NEW.id) THEN
        NEW.member_id := public.tt_grant_role(NEW.society_id, v_user, 'technician');
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tt_roster_autolink() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_roster_autolink ON public.apartment_residents;
CREATE TRIGGER trg_roster_autolink BEFORE INSERT OR UPDATE OF email, phone, status ON public.apartment_residents
  FOR EACH ROW EXECUTE FUNCTION public.tt_roster_autolink();
DROP TRIGGER IF EXISTS trg_roster_autolink ON public.technicians;
CREATE TRIGGER trg_roster_autolink BEFORE INSERT OR UPDATE OF email, phone, is_active, deleted_at ON public.technicians
  FOR EACH ROW EXECUTE FUNCTION public.tt_roster_autolink();

-- Remove a role from a member if no active roster row still needs it.
CREATE OR REPLACE FUNCTION public.tt_revoke_role_if_unused(p_member_id uuid, p_role_key text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_needed boolean;
BEGIN
  IF p_member_id IS NULL THEN RETURN; END IF;
  IF p_role_key = 'resident' THEN
    SELECT EXISTS (SELECT 1 FROM public.apartment_residents WHERE member_id = p_member_id AND status = 'active') INTO v_needed;
  ELSE
    SELECT EXISTS (SELECT 1 FROM public.technicians WHERE member_id = p_member_id AND is_active AND deleted_at IS NULL) INTO v_needed;
  END IF;
  IF v_needed THEN RETURN; END IF;

  DELETE FROM public.user_roles ur USING public.roles r
  WHERE ur.member_id = p_member_id AND r.id = ur.role_id AND r.key = p_role_key;

  UPDATE public.society_members m SET status = 'inactive'
  WHERE m.id = p_member_id AND m.status = 'active'
    AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.member_id = m.id);
END $$;
REVOKE ALL ON FUNCTION public.tt_revoke_role_if_unused(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_roster_revoke()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_lost boolean;
BEGIN
  IF OLD.member_id IS NULL THEN RETURN NULL; END IF;
  IF TG_OP = 'DELETE' THEN
    v_lost := true;
  ELSIF NEW.member_id IS DISTINCT FROM OLD.member_id THEN
    v_lost := true;
  ELSIF TG_TABLE_NAME = 'apartment_residents' THEN
    v_lost := NEW.status <> 'active';
  ELSE
    v_lost := NOT NEW.is_active OR NEW.deleted_at IS NOT NULL;
  END IF;
  IF v_lost THEN
    PERFORM public.tt_revoke_role_if_unused(OLD.member_id,
      CASE WHEN TG_TABLE_NAME = 'apartment_residents' THEN 'resident' ELSE 'technician' END);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.tt_roster_revoke() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_roster_revoke ON public.apartment_residents;
CREATE TRIGGER trg_roster_revoke AFTER UPDATE OR DELETE ON public.apartment_residents
  FOR EACH ROW EXECUTE FUNCTION public.tt_roster_revoke();
DROP TRIGGER IF EXISTS trg_roster_revoke ON public.technicians;
CREATE TRIGGER trg_roster_revoke AFTER UPDATE OR DELETE ON public.technicians
  FOR EACH ROW EXECUTE FUNCTION public.tt_roster_revoke();

-- Re-activating a roster row re-activates an inactive membership.
CREATE OR REPLACE FUNCTION public.tt_grant_role(p_society_id uuid, p_user_id uuid, p_role_key text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_member uuid;
  v_role uuid;
BEGIN
  INSERT INTO public.society_members(society_id, user_id, status)
  VALUES (p_society_id, p_user_id, 'active')
  ON CONFLICT (society_id, user_id) DO UPDATE SET status = 'active'
  RETURNING id INTO v_member;

  SELECT id INTO v_role FROM public.roles WHERE society_id = p_society_id AND key = p_role_key;
  IF v_role IS NULL THEN RAISE EXCEPTION 'role % missing for society', p_role_key; END IF;

  INSERT INTO public.user_roles(society_id, member_id, role_id) VALUES (p_society_id, v_member, v_role)
  ON CONFLICT (member_id, role_id) DO NOTHING;
  RETURN v_member;
END $$;

-- Society staff (admins / helpdesk) management, used by Settings → Team.
CREATE OR REPLACE FUNCTION public.society_set_staff_role(p_society_id uuid, p_user_id uuid, p_role_key text, p_grant boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_member uuid;
BEGIN
  IF NOT public.has_permission(p_society_id, 'roles.manage') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_role_key NOT IN ('society_admin', 'helpdesk') THEN
    RAISE EXCEPTION 'only staff roles can be managed here' USING ERRCODE = '22023';
  END IF;
  IF p_grant THEN
    v_member := public.tt_grant_role(p_society_id, p_user_id, p_role_key);
  ELSE
    SELECT id INTO v_member FROM public.society_members WHERE society_id = p_society_id AND user_id = p_user_id;
    DELETE FROM public.user_roles ur USING public.roles r
    WHERE ur.member_id = v_member AND r.id = ur.role_id AND r.key = p_role_key;
    UPDATE public.society_members m SET status = 'inactive'
    WHERE m.id = v_member AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.member_id = m.id);
  END IF;
  PERFORM public.tt_audit(p_society_id, CASE WHEN p_grant THEN 'staff.role_granted' ELSE 'staff.role_revoked' END,
    'society_members', v_member, jsonb_build_object('role', p_role_key, 'user_id', p_user_id));
END $$;
REVOKE ALL ON FUNCTION public.society_set_staff_role(uuid, uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.society_set_staff_role(uuid, uuid, text, boolean) TO authenticated;

-- Audit trail for roster changes.
CREATE OR REPLACE FUNCTION public.tt_audit_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row jsonb := to_jsonb(coalesce(NEW, OLD));
  v_old jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END;
  v_changed jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(k, v_row->k) INTO v_changed
    FROM jsonb_object_keys(v_row) k
    WHERE v_row->k IS DISTINCT FROM v_old->k AND k NOT IN ('updated_at', 'updated_by');
    IF v_changed IS NULL THEN RETURN NULL; END IF;
  END IF;
  INSERT INTO public.audit_logs(society_id, actor_id, action, entity, entity_id, details)
  VALUES ((v_row->>'society_id')::uuid, auth.uid(), TG_TABLE_NAME || '.' || lower(TG_OP), TG_TABLE_NAME,
          (v_row->>'id')::uuid, coalesce(v_changed, '{}'::jsonb));
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.tt_audit_row() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['apartment_residents','technicians','vendors','service_pricing','society_settings','buildings']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_row ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg_audit_row AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tt_audit_row()', t);
  END LOOP;
END $$;
