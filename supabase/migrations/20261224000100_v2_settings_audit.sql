-- =============================================================================
-- Tap & Toggle v2 — Phase 2: audit trail for settings and access changes.
-- =============================================================================

-- role_permissions has no society_id: resolve it through the role.
CREATE OR REPLACE FUNCTION public.tt_audit_role_permission()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role public.roles%ROWTYPE;
  v_rp record := coalesce(NEW, OLD);
BEGIN
  SELECT * INTO v_role FROM public.roles WHERE id = v_rp.role_id;
  IF v_role.society_id IS NULL THEN RETURN NULL; END IF; -- templates / cascades
  INSERT INTO public.audit_logs(society_id, actor_id, action, entity, entity_id, details)
  VALUES (v_role.society_id, auth.uid(),
          CASE WHEN TG_OP = 'INSERT' THEN 'role.permission_granted' ELSE 'role.permission_revoked' END,
          'roles', v_role.id, jsonb_build_object('role', v_role.key, 'permission', v_rp.permission_key));
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.tt_audit_role_permission() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_role_permission ON public.role_permissions;
CREATE TRIGGER trg_audit_role_permission AFTER INSERT OR DELETE ON public.role_permissions
  FOR EACH ROW WHEN (pg_trigger_depth() < 1) EXECUTE FUNCTION public.tt_audit_role_permission();

-- Society profile changes (societies rows have no society_id column).
CREATE OR REPLACE FUNCTION public.tt_audit_society()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_changed jsonb;
BEGIN
  SELECT jsonb_object_agg(k, to_jsonb(NEW)->k) INTO v_changed
  FROM jsonb_object_keys(to_jsonb(NEW)) k
  WHERE to_jsonb(NEW)->k IS DISTINCT FROM to_jsonb(OLD)->k AND k NOT IN ('updated_at', 'updated_by');
  IF v_changed IS NOT NULL THEN
    INSERT INTO public.audit_logs(society_id, actor_id, action, entity, entity_id, details)
    VALUES (NEW.id, auth.uid(), 'societies.update', 'societies', NEW.id, v_changed);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.tt_audit_society() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_society ON public.societies;
CREATE TRIGGER trg_audit_society AFTER UPDATE ON public.societies
  FOR EACH ROW EXECUTE FUNCTION public.tt_audit_society();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['society_holidays','service_categories','service_subcategories','user_roles','technician_leaves']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_row ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg_audit_row AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tt_audit_row()', t);
  END LOOP;
END $$;

-- Helpdesk schedules and reschedules visits (spec: "creates bookings, schedules, escalates").
INSERT INTO public.role_permissions(role_id, permission_key)
SELECT r.id, 'bookings.manage' FROM public.roles r
WHERE r.key = 'helpdesk' AND r.society_id IS NULL
ON CONFLICT DO NOTHING;
