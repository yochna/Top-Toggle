-- Audit trail for configuration tables that staff edit directly (under RLS)
-- rather than through RPCs: settings, holidays, service areas, catalogue,
-- pricing, team and roles. Each insert/update/delete writes one audit row with
-- the changed columns.
CREATE OR REPLACE FUNCTION public.tt_audit_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_new jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  v_old jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_row jsonb := coalesce(v_new, v_old);
  v_key text := coalesce(v_row->>'id', v_row->>'user_id');
  v_id uuid := CASE WHEN v_key ~* '^[0-9a-f-]{36}$' THEN v_key::uuid END;
  v_changes jsonb := '{}'::jsonb;
  k text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    FOR k IN SELECT jsonb_object_keys(v_new) LOOP
      IF k NOT IN ('updated_at', 'updated_by') AND v_new->k IS DISTINCT FROM v_old->k THEN
        v_changes := v_changes || jsonb_build_object(k, jsonb_build_object('from', v_old->k, 'to', v_new->k));
      END IF;
    END LOOP;
    IF v_changes = '{}'::jsonb THEN RETURN NULL; END IF;
  ELSE
    v_changes := v_row - 'created_at' - 'updated_at' - 'created_by' - 'updated_by';
  END IF;
  INSERT INTO public.audit_logs(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), TG_TABLE_NAME || '.' || lower(TG_OP), TG_TABLE_NAME, v_id,
    CASE WHEN v_id IS NULL AND v_key IS NULL THEN jsonb_build_object('row', v_changes) ELSE v_changes END);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.tt_audit_row() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['app_settings', 'holidays', 'service_areas', 'service_categories', 'service_subcategories',
                           'service_pricing', 'staff_members', 'staff_roles', 'roles', 'role_permissions'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_row ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg_audit_row AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tt_audit_row()', t);
  END LOOP;
END $$;
