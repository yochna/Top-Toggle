-- =============================================================================
-- Tap & Toggle v2 — 4/5 Security: permission catalogue, role templates,
-- authorisation helpers, grants, RLS policies, storage, onboarding triggers.
--
-- Rules:
--  * Every v2 table has RLS enabled. anon gets nothing.
--  * Policies call helper functions (has_permission, can_view_booking, ...)
--    rather than comparing role names, so roles stay configurable.
--  * Helpers are SECURITY DEFINER with a pinned search_path so they can read
--    membership tables without recursive RLS evaluation.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Permission catalogue & role templates
-- ---------------------------------------------------------------------------
INSERT INTO public.permissions(key, description) VALUES
  ('society.manage',            'Edit society profile, settings, holidays'),
  ('structure.manage',          'Manage towers, floors and apartments'),
  ('residents.view',            'View resident directory'),
  ('residents.manage',          'Add, import, edit and deactivate residents'),
  ('technicians.view',          'View technicians and their availability'),
  ('technicians.manage',        'Add and edit technicians, override availability'),
  ('vendors.manage',            'Manage external vendors'),
  ('services.manage',           'Manage service catalogue'),
  ('pricing.manage',            'Manage service pricing'),
  ('bookings.create',           'Create bookings for own apartment'),
  ('bookings.create_for_others','Create bookings on behalf of residents'),
  ('bookings.view_all',         'View all society bookings'),
  ('bookings.manage',           'Change booking status, schedule, cancel'),
  ('bookings.assign',           'Assign and reassign technicians'),
  ('notes.manage',              'Read and write internal booking notes'),
  ('complaints.view',           'View all complaints'),
  ('complaints.manage',         'Update, escalate and resolve complaints'),
  ('payments.view',             'View payments'),
  ('payments.record',           'Record manual payments'),
  ('payments.refund',           'Record refunds'),
  ('reports.view',              'View reports and analytics'),
  ('roles.manage',              'Manage roles and member permissions'),
  ('audit.view',                'View audit log'),
  ('jobs.work',                 'Work on assigned jobs as a technician')
ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;

INSERT INTO public.roles(society_id, key, name, description, is_system) VALUES
  (NULL, 'society_admin', 'Society administrator', 'Full control of one society', true),
  (NULL, 'helpdesk',      'Helpdesk / reception',  'Creates bookings for residents, schedules, escalates', true),
  (NULL, 'technician',    'Technician',            'Works on assigned jobs', true),
  (NULL, 'resident',      'Resident',              'Books services for own apartment', true)
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions(role_id, permission_key)
SELECT r.id, p.key FROM public.roles r CROSS JOIN public.permissions p
WHERE r.society_id IS NULL AND r.key = 'society_admin' AND p.key NOT IN ('jobs.work', 'bookings.create')
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions(role_id, permission_key)
SELECT r.id, p FROM public.roles r CROSS JOIN unnest(ARRAY[
  'residents.view','technicians.view','bookings.create_for_others','bookings.view_all','bookings.assign',
  'notes.manage','complaints.view','complaints.manage','payments.view'
]) AS p WHERE r.society_id IS NULL AND r.key = 'helpdesk'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions(role_id, permission_key)
SELECT r.id, 'jobs.work' FROM public.roles r WHERE r.society_id IS NULL AND r.key = 'technician'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions(role_id, permission_key)
SELECT r.id, 'bookings.create' FROM public.roles r WHERE r.society_id IS NULL AND r.key = 'resident'
ON CONFLICT DO NOTHING;

-- Default catalogue templates (society_id NULL). Copied into each new society.
WITH cats(slug, name, icon, ord, emergency, subs) AS (VALUES
  ('electrician', 'Electrician', 'zap', 1, true,
    ARRAY['Light not working','Switchboard issue','Fan repair','Wiring issue','MCB tripping','New electrical installation']),
  ('plumber', 'Plumber', 'droplets', 2, true,
    ARRAY['Tap leakage','Bathroom leakage','Blocked drain','Flush repair','Water pressure issue','Pipe leakage','New installation']),
  ('carpenter', 'Carpenter', 'hammer', 3, false,
    ARRAY['Door or hinge repair','Lock repair','Furniture repair','Cabinet or drawer issue','New fitting']),
  ('ac-service', 'AC Service', 'air-vent', 4, false,
    ARRAY['AC not cooling','Water leaking from AC','General service','Gas refill','Installation or uninstallation']),
  ('appliance-repair', 'Appliance Repair', 'washing-machine', 5, false,
    ARRAY['Washing machine','Refrigerator','Microwave','Geyser','Water purifier']),
  ('painting', 'Painting', 'paint-roller', 6, false,
    ARRAY['Touch-up','Single room','Damp or seepage patch','Full flat']),
  ('pest-control', 'Pest Control', 'bug', 7, false,
    ARRAY['Cockroaches','Termites','Bed bugs','Mosquitoes','Rodents']),
  ('general-maintenance', 'General Maintenance', 'wrench', 8, false,
    ARRAY['Drilling or mounting','Curtain rod or fixture','Tile repair','Minor masonry'])
), ins AS (
  INSERT INTO public.service_categories(society_id, slug, name, icon, display_order, allow_emergency)
  SELECT NULL::uuid, slug, name, icon, ord, emergency FROM cats
  ON CONFLICT DO NOTHING
  RETURNING id, slug
)
INSERT INTO public.service_subcategories(society_id, category_id, name, display_order, is_other)
SELECT NULL::uuid, ins.id, s.name, s.ord::int, false
FROM ins JOIN cats ON cats.slug = ins.slug
CROSS JOIN LATERAL unnest(cats.subs) WITH ORDINALITY AS s(name, ord)
UNION ALL
SELECT NULL::uuid, ins.id, 'Other', 99, true FROM ins
ON CONFLICT DO NOTHING;

INSERT INTO public.subscription_plans(code, name, description, max_apartments, price_monthly) VALUES
  ('starter', 'Starter', 'Up to 500 apartments', 500, 0),
  ('growth', 'Growth', 'Up to 2,000 apartments', 2000, 0),
  ('enterprise', 'Enterprise', 'Unlimited apartments', NULL, 0)
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Authorisation helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid() AND is_active);
$$;

-- Active membership id of the current user in a society (NULL if none or society not usable).
CREATE OR REPLACE FUNCTION public.current_member_id(p_society_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.id FROM public.society_members m
  JOIN public.societies s ON s.id = m.society_id
  WHERE m.society_id = p_society_id AND m.user_id = auth.uid() AND m.status = 'active'
    AND s.status IN ('onboarding', 'active') AND s.deleted_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.is_society_member(p_society_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.current_member_id(p_society_id) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.has_permission(p_society_id uuid, p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.society_members m
    JOIN public.societies s ON s.id = m.society_id
    JOIN public.user_roles ur ON ur.member_id = m.id
    JOIN public.role_permissions rp ON rp.role_id = ur.role_id
    WHERE m.society_id = p_society_id AND m.user_id = auth.uid() AND m.status = 'active'
      AND s.status IN ('onboarding', 'active') AND s.deleted_at IS NULL
      AND rp.permission_key = p_permission
  );
$$;

-- All permission keys the current user holds in a society (for UI gating).
CREATE OR REPLACE FUNCTION public.my_permissions(p_society_id uuid)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(DISTINCT rp.permission_key ORDER BY rp.permission_key), '{}')
  FROM public.society_members m
  JOIN public.societies s ON s.id = m.society_id
  JOIN public.user_roles ur ON ur.member_id = m.id
  JOIN public.role_permissions rp ON rp.role_id = ur.role_id
  WHERE m.society_id = p_society_id AND m.user_id = auth.uid() AND m.status = 'active'
    AND s.status IN ('onboarding', 'active') AND s.deleted_at IS NULL;
$$;

-- Technician row of the current user in a society.
CREATE OR REPLACE FUNCTION public.current_technician_id(p_society_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id FROM public.technicians t
  WHERE t.society_id = p_society_id AND t.is_active AND t.deleted_at IS NULL
    AND t.member_id = public.current_member_id(p_society_id)
    AND public.has_permission(p_society_id, 'jobs.work');
$$;

-- Apartments where the current user is an active resident.
CREATE OR REPLACE FUNCTION public.my_apartment_ids(p_society_id uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT ar.apartment_id FROM public.apartment_residents ar
  WHERE ar.society_id = p_society_id AND ar.status = 'active'
    AND ar.member_id = public.current_member_id(p_society_id);
$$;

CREATE OR REPLACE FUNCTION public.is_booking_resident(p_booking_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.bookings b
    JOIN public.society_settings ss ON ss.society_id = b.society_id
    WHERE b.id = p_booking_id
      AND public.current_member_id(b.society_id) IS NOT NULL
      AND (
        b.resident_member_id = public.current_member_id(b.society_id)
        OR (ss.share_bookings_with_household AND b.apartment_id IN (SELECT public.my_apartment_ids(b.society_id)))
      )
  );
$$;

-- Technician may see a booking only while it is (or was, until they completed it) theirs.
CREATE OR REPLACE FUNCTION public.is_booking_technician(p_booking_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.booking_assignments a
    JOIN public.bookings b ON b.id = a.booking_id
    WHERE a.booking_id = p_booking_id
      AND a.status IN ('pending', 'accepted', 'completed')
      AND a.technician_id = public.current_technician_id(b.society_id)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_booking(p_booking_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.bookings b WHERE b.id = p_booking_id AND (
      public.has_permission(b.society_id, 'bookings.view_all')
      OR public.is_platform_admin()
    )
  ) OR public.is_booking_resident(p_booking_id) OR public.is_booking_technician(p_booking_id);
$$;

-- Profiles are visible to: self, platform admins, society staff who can view
-- residents/technicians in a shared society, the technician assigned to that
-- person's booking, and residents whose booking that technician holds.
CREATE OR REPLACE FUNCTION public.can_view_profile(p_profile_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_profile_id = auth.uid()
    OR public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.society_members m
      WHERE m.user_id = p_profile_id
        AND (public.has_permission(m.society_id, 'residents.view') OR public.has_permission(m.society_id, 'technicians.view')
             OR public.has_permission(m.society_id, 'roles.manage'))
    )
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      JOIN public.society_members m ON m.id = b.resident_member_id
      WHERE m.user_id = p_profile_id AND public.is_booking_technician(b.id)
    );
$$;

CREATE OR REPLACE FUNCTION public.can_view_technician(p_technician_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.technicians t WHERE t.id = p_technician_id AND (
      public.has_permission(t.society_id, 'technicians.view')
      OR public.has_permission(t.society_id, 'bookings.view_all')
      OR public.is_platform_admin()
      OR t.id = public.current_technician_id(t.society_id)
      OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.technician_id = t.id AND public.is_booking_resident(b.id))
    )
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin(), public.current_member_id(uuid), public.is_society_member(uuid),
  public.has_permission(uuid, text), public.my_permissions(uuid), public.current_technician_id(uuid),
  public.my_apartment_ids(uuid), public.is_booking_resident(uuid), public.is_booking_technician(uuid),
  public.can_view_booking(uuid), public.can_view_profile(uuid), public.can_view_technician(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin(), public.current_member_id(uuid), public.is_society_member(uuid),
  public.has_permission(uuid, text), public.my_permissions(uuid), public.current_technician_id(uuid),
  public.my_apartment_ids(uuid), public.is_booking_resident(uuid), public.is_booking_technician(uuid),
  public.can_view_booking(uuid), public.can_view_profile(uuid), public.can_view_technician(uuid)
  TO authenticated, service_role;

-- Internal trigger/utility functions are never callable by API roles.
REVOKE ALL ON FUNCTION public.tt_touch_updated(), public.tt_set_created_by(), public.tt_add_audit_columns_triggers(regclass),
  public.tt_user_roles_same_society(), public.tt_audit(uuid, text, text, uuid, jsonb), public.tt_prevent_mutation(),
  public.tt_assert_same_society(), public.tt_assert_same_society_ops()
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Society seeding on creation
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_seed_society()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r record;
  v_new_role uuid;
  c record;
  v_new_cat uuid;
BEGIN
  INSERT INTO public.society_settings(society_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;

  FOR r IN SELECT * FROM public.roles WHERE society_id IS NULL LOOP
    INSERT INTO public.roles(society_id, key, name, description, is_system)
    VALUES (NEW.id, r.key, r.name, r.description, r.is_system)
    RETURNING id INTO v_new_role;
    INSERT INTO public.role_permissions(role_id, permission_key)
    SELECT v_new_role, permission_key FROM public.role_permissions WHERE role_id = r.id;
  END LOOP;

  FOR c IN SELECT * FROM public.service_categories WHERE society_id IS NULL AND deleted_at IS NULL ORDER BY display_order LOOP
    INSERT INTO public.service_categories(society_id, template_id, slug, name, description, icon, display_order,
      estimated_duration_minutes, allow_urgent, allow_emergency, requires_photo)
    VALUES (NEW.id, c.id, c.slug, c.name, c.description, c.icon, c.display_order,
      c.estimated_duration_minutes, c.allow_urgent, c.allow_emergency, c.requires_photo)
    RETURNING id INTO v_new_cat;
    INSERT INTO public.service_subcategories(society_id, category_id, name, description, display_order, is_other)
    SELECT NEW.id, v_new_cat, s.name, s.description, s.display_order, s.is_other
    FROM public.service_subcategories s WHERE s.category_id = c.id AND s.deleted_at IS NULL;
  END LOOP;

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tt_seed_society() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_seed_society ON public.societies;
CREATE TRIGGER trg_seed_society AFTER INSERT ON public.societies FOR EACH ROW EXECUTE FUNCTION public.tt_seed_society();

-- ---------------------------------------------------------------------------
-- Profiles & roster linking
-- ---------------------------------------------------------------------------
-- Grants the role `p_role_key` to a user in a society, creating the membership if needed.
CREATE OR REPLACE FUNCTION public.tt_grant_role(p_society_id uuid, p_user_id uuid, p_role_key text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_member uuid;
  v_role uuid;
BEGIN
  INSERT INTO public.society_members(society_id, user_id, status)
  VALUES (p_society_id, p_user_id, 'active')
  ON CONFLICT (society_id, user_id) DO UPDATE SET status = CASE
    WHEN public.society_members.status = 'invited' THEN 'active'::public.member_status
    ELSE public.society_members.status END
  RETURNING id INTO v_member;

  SELECT id INTO v_role FROM public.roles WHERE society_id = p_society_id AND key = p_role_key;
  IF v_role IS NULL THEN RAISE EXCEPTION 'role % missing for society', p_role_key; END IF;

  INSERT INTO public.user_roles(society_id, member_id, role_id) VALUES (p_society_id, v_member, v_role)
  ON CONFLICT (member_id, role_id) DO NOTHING;
  RETURN v_member;
END $$;
REVOKE ALL ON FUNCTION public.tt_grant_role(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

-- Links roster rows (apartment_residents, technicians) to a user whose email or
-- phone is VERIFIED and matches. Unverified identifiers never grant access.
CREATE OR REPLACE FUNCTION public.tt_link_roster(p_user_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email citext;
  v_phone text;
  r record;
  v_member uuid;
  v_count integer := 0;
BEGIN
  SELECT CASE WHEN u.email_confirmed_at IS NOT NULL THEN u.email END::citext,
         CASE WHEN u.phone_confirmed_at IS NOT NULL AND u.phone IS NOT NULL
              THEN '+' || ltrim(u.phone, '+') END
  INTO v_email, v_phone
  FROM auth.users u WHERE u.id = p_user_id;

  IF v_email IS NULL AND v_phone IS NULL THEN RETURN 0; END IF;

  FOR r IN
    SELECT ar.* FROM public.apartment_residents ar
    JOIN public.societies s ON s.id = ar.society_id AND s.deleted_at IS NULL
    WHERE ar.status = 'active' AND ar.member_id IS NULL
      AND ((v_email IS NOT NULL AND ar.email = v_email) OR (v_phone IS NOT NULL AND ar.phone = v_phone))
  LOOP
    v_member := public.tt_grant_role(r.society_id, p_user_id, 'resident');
    UPDATE public.apartment_residents SET member_id = v_member WHERE id = r.id;
    v_count := v_count + 1;
  END LOOP;

  FOR r IN
    SELECT t.* FROM public.technicians t
    WHERE t.is_active AND t.deleted_at IS NULL AND t.member_id IS NULL
      AND ((v_email IS NOT NULL AND t.email = v_email) OR (v_phone IS NOT NULL AND t.phone = v_phone))
  LOOP
    v_member := public.tt_grant_role(r.society_id, p_user_id, 'technician');
    UPDATE public.technicians SET member_id = v_member WHERE id = r.id;
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.tt_link_roster(uuid) FROM PUBLIC, anon, authenticated;

-- Callable by a signed-in user to pick up roster entries added after sign-up.
CREATE OR REPLACE FUNCTION public.claim_my_memberships()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  RETURN public.tt_link_roster(auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.claim_my_memberships() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_my_memberships() TO authenticated;

CREATE OR REPLACE FUNCTION public.tt_handle_auth_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles(id, email, phone, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    CASE WHEN NEW.phone IS NOT NULL AND NEW.phone <> '' THEN '+' || ltrim(NEW.phone, '+') END,
    nullif(trim(coalesce(NEW.raw_user_meta_data->>'full_name', '')), '')
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    phone = coalesce(EXCLUDED.phone, public.profiles.phone),
    full_name = coalesce(public.profiles.full_name, EXCLUDED.full_name);
  PERFORM public.tt_link_roster(NEW.id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tt_handle_auth_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tt_auth_user_created ON auth.users;
CREATE TRIGGER trg_tt_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.tt_handle_auth_user();
DROP TRIGGER IF EXISTS trg_tt_auth_user_verified ON auth.users;
CREATE TRIGGER trg_tt_auth_user_verified AFTER UPDATE OF email, phone, email_confirmed_at, phone_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.tt_handle_auth_user();

-- Keep at least one active society admin per society.
CREATE OR REPLACE FUNCTION public.tt_protect_last_admin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_society uuid := OLD.society_id;
  v_excluded_role uuid;
  v_excluded_member uuid;
  v_remaining integer;
BEGIN
  IF TG_TABLE_NAME = 'user_roles' THEN
    IF NOT EXISTS (SELECT 1 FROM public.roles WHERE id = OLD.role_id AND key = 'society_admin') THEN
      RETURN OLD;
    END IF;
    v_excluded_role := OLD.id;
  ELSE -- society_members
    IF TG_OP = 'UPDATE' THEN
      IF NEW.status = 'active' OR OLD.status <> 'active' THEN RETURN NEW; END IF;
    END IF;
    v_excluded_member := OLD.id;
  END IF;

  -- Whole society being deleted (cascade): allow.
  IF NOT EXISTS (SELECT 1 FROM public.societies WHERE id = v_society) THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  SELECT count(*) INTO v_remaining
  FROM public.user_roles ur
  JOIN public.roles r ON r.id = ur.role_id AND r.key = 'society_admin'
  JOIN public.society_members m ON m.id = ur.member_id AND m.status = 'active'
  WHERE ur.society_id = v_society
    AND ur.id IS DISTINCT FROM v_excluded_role
    AND m.id IS DISTINCT FROM v_excluded_member;

  IF v_remaining = 0 AND EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id AND r.key = 'society_admin'
    JOIN public.society_members m ON m.id = ur.member_id
    WHERE ur.society_id = v_society AND (ur.id = v_excluded_role OR m.id = v_excluded_member)
  ) THEN
    RAISE EXCEPTION 'a society must keep at least one active administrator' USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION public.tt_protect_last_admin() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_protect_last_admin ON public.user_roles;
CREATE TRIGGER trg_protect_last_admin BEFORE DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.tt_protect_last_admin();
DROP TRIGGER IF EXISTS trg_protect_last_admin ON public.society_members;
CREATE TRIGGER trg_protect_last_admin BEFORE UPDATE OF status OR DELETE ON public.society_members
  FOR EACH ROW EXECUTE FUNCTION public.tt_protect_last_admin();

-- ---------------------------------------------------------------------------
-- Grants (v1 hardening revoked default grants, so every grant is explicit)
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'subscription_plans','societies','society_subscriptions','profiles','platform_admins','society_members',
    'permissions','roles','role_permissions','user_roles','buildings','floors','apartments','apartment_residents',
    'society_settings','society_holidays','society_counters','audit_logs',
    'service_categories','service_subcategories','service_items','service_pricing','vendors','technicians',
    'technician_skills','technician_availability','technician_leaves',
    'bookings','booking_assignments','booking_status_history','booking_attachments','booking_internal_notes',
    'booking_estimates','estimate_items','estimate_approvals','payments','payment_transactions','payment_receipts',
    'refunds','reviews','complaints','complaint_history','notifications','notification_preferences',
    'notification_delivery_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- Read access (rows filtered by RLS)
GRANT SELECT ON
  public.subscription_plans, public.societies, public.society_subscriptions, public.profiles, public.platform_admins,
  public.society_members, public.permissions, public.roles, public.role_permissions, public.user_roles,
  public.buildings, public.floors, public.apartments, public.apartment_residents, public.society_settings,
  public.society_holidays, public.audit_logs, public.service_categories, public.service_subcategories,
  public.service_items, public.service_pricing, public.vendors, public.technicians, public.technician_skills,
  public.technician_availability, public.technician_leaves, public.bookings, public.booking_assignments,
  public.booking_status_history, public.booking_attachments, public.booking_internal_notes, public.booking_estimates,
  public.estimate_items, public.estimate_approvals, public.payments, public.payment_transactions,
  public.payment_receipts, public.refunds, public.reviews, public.complaints, public.complaint_history,
  public.notifications, public.notification_preferences
TO authenticated;

-- Direct writes allowed only on configuration tables (still RLS-checked).
GRANT INSERT, UPDATE, DELETE ON
  public.buildings, public.floors, public.apartments, public.apartment_residents, public.society_holidays,
  public.service_categories, public.service_subcategories, public.service_items, public.service_pricing,
  public.vendors, public.technicians, public.technician_skills, public.technician_availability,
  public.technician_leaves, public.role_permissions, public.user_roles, public.notification_preferences
TO authenticated;
GRANT UPDATE (name, address_line, city, state, pincode, contact_email, contact_phone, logo_path) ON public.societies TO authenticated;
GRANT UPDATE (working_days, work_start, work_end, slot_minutes, max_bookings_per_slot, booking_horizon_days,
  emergency_enabled, emergency_contact_phone, cancel_cutoff_hours, reschedule_cutoff_hours,
  share_bookings_with_household, technicians_set_own_availability) ON public.society_settings TO authenticated;
GRANT UPDATE (full_name, phone, avatar_path) ON public.profiles TO authenticated;
GRANT UPDATE (status) ON public.society_members TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
GRANT INSERT, UPDATE (name, description) ON public.roles TO authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- ---------------------------------------------------------------------------
-- RLS policies
-- ---------------------------------------------------------------------------
-- Platform
CREATE POLICY p_plans_read ON public.subscription_plans FOR SELECT TO authenticated
  USING (public.is_platform_admin());
CREATE POLICY p_platform_admins_read ON public.platform_admins FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin());

CREATE POLICY p_societies_read ON public.societies FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR public.is_society_member(id));
CREATE POLICY p_societies_update ON public.societies FOR UPDATE TO authenticated
  USING (public.has_permission(id, 'society.manage')) WITH CHECK (public.has_permission(id, 'society.manage'));

CREATE POLICY p_society_subscriptions_read ON public.society_subscriptions FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR public.has_permission(society_id, 'society.manage'));

-- Identity
CREATE POLICY p_profiles_read ON public.profiles FOR SELECT TO authenticated USING (public.can_view_profile(id));
CREATE POLICY p_profiles_update_self ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid()) WITH CHECK (id = auth.uid());

CREATE POLICY p_members_read ON public.society_members FOR SELECT TO authenticated USING (
  user_id = auth.uid() OR public.is_platform_admin()
  OR public.has_permission(society_id, 'residents.view') OR public.has_permission(society_id, 'technicians.view')
  OR public.has_permission(society_id, 'roles.manage')
);
CREATE POLICY p_members_update ON public.society_members FOR UPDATE TO authenticated
  USING (public.has_permission(society_id, 'residents.manage') OR public.has_permission(society_id, 'roles.manage'))
  WITH CHECK (public.has_permission(society_id, 'residents.manage') OR public.has_permission(society_id, 'roles.manage'));

CREATE POLICY p_permissions_read ON public.permissions FOR SELECT TO authenticated USING (true);

CREATE POLICY p_roles_read ON public.roles FOR SELECT TO authenticated
  USING ((society_id IS NULL AND public.is_platform_admin()) OR (society_id IS NOT NULL AND (public.is_society_member(society_id) OR public.is_platform_admin())));
CREATE POLICY p_roles_insert ON public.roles FOR INSERT TO authenticated
  WITH CHECK (society_id IS NOT NULL AND NOT is_system AND public.has_permission(society_id, 'roles.manage'));
CREATE POLICY p_roles_update ON public.roles FOR UPDATE TO authenticated
  USING (society_id IS NOT NULL AND public.has_permission(society_id, 'roles.manage'))
  WITH CHECK (society_id IS NOT NULL AND public.has_permission(society_id, 'roles.manage'));

CREATE POLICY p_role_permissions_read ON public.role_permissions FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.roles r WHERE r.id = role_id AND (
    (r.society_id IS NOT NULL AND public.is_society_member(r.society_id)) OR public.is_platform_admin()))
);
-- The society_admin role's permissions are fixed so admins cannot lock themselves out.
CREATE POLICY p_role_permissions_write ON public.role_permissions FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.roles r WHERE r.id = role_id AND r.society_id IS NOT NULL
                 AND r.key <> 'society_admin' AND public.has_permission(r.society_id, 'roles.manage')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.roles r WHERE r.id = role_id AND r.society_id IS NOT NULL
                 AND r.key <> 'society_admin' AND public.has_permission(r.society_id, 'roles.manage')));

CREATE POLICY p_user_roles_read ON public.user_roles FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.society_members m WHERE m.id = member_id AND m.user_id = auth.uid())
  OR public.has_permission(society_id, 'roles.manage') OR public.has_permission(society_id, 'residents.view')
  OR public.has_permission(society_id, 'technicians.view') OR public.is_platform_admin()
);
CREATE POLICY p_user_roles_write ON public.user_roles FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'roles.manage'))
  WITH CHECK (public.has_permission(society_id, 'roles.manage'));

-- Structure: any member may read (needed to show own flat); structure.manage writes.
CREATE POLICY p_buildings_read ON public.buildings FOR SELECT TO authenticated
  USING (public.is_society_member(society_id) OR public.is_platform_admin());
CREATE POLICY p_buildings_write ON public.buildings FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'structure.manage')) WITH CHECK (public.has_permission(society_id, 'structure.manage'));
CREATE POLICY p_floors_read ON public.floors FOR SELECT TO authenticated
  USING (public.is_society_member(society_id) OR public.is_platform_admin());
CREATE POLICY p_floors_write ON public.floors FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'structure.manage')) WITH CHECK (public.has_permission(society_id, 'structure.manage'));
CREATE POLICY p_apartments_read ON public.apartments FOR SELECT TO authenticated
  USING (public.is_society_member(society_id) OR public.is_platform_admin());
CREATE POLICY p_apartments_write ON public.apartments FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'structure.manage')) WITH CHECK (public.has_permission(society_id, 'structure.manage'));

-- Residents: self + household (same flat) + staff with residents.view.
CREATE POLICY p_apartment_residents_read ON public.apartment_residents FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'residents.view')
  OR member_id = public.current_member_id(society_id)
  OR (status = 'active' AND apartment_id IN (SELECT public.my_apartment_ids(society_id)))
);
CREATE POLICY p_apartment_residents_write ON public.apartment_residents FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'residents.manage')) WITH CHECK (public.has_permission(society_id, 'residents.manage'));

CREATE POLICY p_society_settings_read ON public.society_settings FOR SELECT TO authenticated
  USING (public.is_society_member(society_id) OR public.is_platform_admin());
CREATE POLICY p_society_settings_update ON public.society_settings FOR UPDATE TO authenticated
  USING (public.has_permission(society_id, 'society.manage')) WITH CHECK (public.has_permission(society_id, 'society.manage'));
CREATE POLICY p_society_holidays_read ON public.society_holidays FOR SELECT TO authenticated
  USING (public.is_society_member(society_id));
CREATE POLICY p_society_holidays_write ON public.society_holidays FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'society.manage')) WITH CHECK (public.has_permission(society_id, 'society.manage'));

CREATE POLICY p_audit_logs_read ON public.audit_logs FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR (society_id IS NOT NULL AND public.has_permission(society_id, 'audit.view')));

-- Catalogue: members read active, visible entries; managers read everything in their society.
CREATE POLICY p_service_categories_read ON public.service_categories FOR SELECT TO authenticated USING (
  (society_id IS NULL AND public.is_platform_admin())
  OR (society_id IS NOT NULL AND (
    public.has_permission(society_id, 'services.manage') OR public.has_permission(society_id, 'pricing.manage')
    OR public.is_platform_admin()
    OR (public.is_society_member(society_id) AND is_active AND deleted_at IS NULL
        AND (resident_visible
             OR public.has_permission(society_id, 'bookings.create_for_others')
             OR public.has_permission(society_id, 'bookings.view_all')
             OR public.has_permission(society_id, 'jobs.work')))
  ))
);
CREATE POLICY p_service_categories_write ON public.service_categories FOR ALL TO authenticated
  USING (society_id IS NOT NULL AND public.has_permission(society_id, 'services.manage'))
  WITH CHECK (society_id IS NOT NULL AND public.has_permission(society_id, 'services.manage'));

CREATE POLICY p_service_subcategories_read ON public.service_subcategories FOR SELECT TO authenticated USING (
  (society_id IS NULL AND public.is_platform_admin())
  OR (society_id IS NOT NULL AND (
    public.has_permission(society_id, 'services.manage') OR public.has_permission(society_id, 'pricing.manage')
    OR public.is_platform_admin()
    OR (public.is_society_member(society_id) AND is_active AND deleted_at IS NULL)
  ))
);
CREATE POLICY p_service_subcategories_write ON public.service_subcategories FOR ALL TO authenticated
  USING (society_id IS NOT NULL AND public.has_permission(society_id, 'services.manage'))
  WITH CHECK (society_id IS NOT NULL AND public.has_permission(society_id, 'services.manage'));

CREATE POLICY p_service_items_read ON public.service_items FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'services.manage') OR public.has_permission(society_id, 'pricing.manage')
  OR (public.is_society_member(society_id) AND is_active AND deleted_at IS NULL)
);
CREATE POLICY p_service_items_write ON public.service_items FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'services.manage')) WITH CHECK (public.has_permission(society_id, 'services.manage'));

CREATE POLICY p_service_pricing_read ON public.service_pricing FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'pricing.manage') OR (public.is_society_member(society_id) AND is_active)
);
CREATE POLICY p_service_pricing_write ON public.service_pricing FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'pricing.manage')) WITH CHECK (public.has_permission(society_id, 'pricing.manage'));

-- Vendors & technicians
CREATE POLICY p_vendors_read ON public.vendors FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'vendors.manage') OR public.has_permission(society_id, 'technicians.view')
);
CREATE POLICY p_vendors_write ON public.vendors FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'vendors.manage')) WITH CHECK (public.has_permission(society_id, 'vendors.manage'));

CREATE POLICY p_technicians_read ON public.technicians FOR SELECT TO authenticated USING (public.can_view_technician(id));
CREATE POLICY p_technicians_write ON public.technicians FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'technicians.manage')) WITH CHECK (public.has_permission(society_id, 'technicians.manage'));

CREATE POLICY p_technician_skills_read ON public.technician_skills FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'technicians.view') OR public.has_permission(society_id, 'bookings.assign')
  OR technician_id = public.current_technician_id(society_id)
);
CREATE POLICY p_technician_skills_write ON public.technician_skills FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'technicians.manage')) WITH CHECK (public.has_permission(society_id, 'technicians.manage'));

CREATE POLICY p_technician_availability_read ON public.technician_availability FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'technicians.view') OR public.has_permission(society_id, 'bookings.assign')
  OR technician_id = public.current_technician_id(society_id)
);
CREATE POLICY p_technician_availability_write ON public.technician_availability FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'technicians.manage')) WITH CHECK (public.has_permission(society_id, 'technicians.manage'));

CREATE POLICY p_technician_leaves_read ON public.technician_leaves FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'technicians.view') OR public.has_permission(society_id, 'bookings.assign')
  OR technician_id = public.current_technician_id(society_id)
);
CREATE POLICY p_technician_leaves_write ON public.technician_leaves FOR ALL TO authenticated
  USING (public.has_permission(society_id, 'technicians.manage')) WITH CHECK (public.has_permission(society_id, 'technicians.manage'));

-- Bookings & children: read-only via RLS; writes through RPCs.
CREATE POLICY p_bookings_read ON public.bookings FOR SELECT TO authenticated USING (public.can_view_booking(id));

CREATE POLICY p_booking_assignments_read ON public.booking_assignments FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'bookings.view_all')
  OR technician_id = public.current_technician_id(society_id)
  OR (status IN ('pending', 'accepted', 'completed') AND public.is_booking_resident(booking_id))
);

CREATE POLICY p_booking_status_history_read ON public.booking_status_history FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'bookings.view_all')
  OR public.is_booking_technician(booking_id)
  OR (resident_visible AND public.is_booking_resident(booking_id))
);

CREATE POLICY p_booking_attachments_read ON public.booking_attachments FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND public.can_view_booking(booking_id));

CREATE POLICY p_booking_internal_notes_read ON public.booking_internal_notes FOR SELECT TO authenticated
  USING (public.has_permission(society_id, 'notes.manage'));

CREATE POLICY p_booking_estimates_read ON public.booking_estimates FOR SELECT TO authenticated USING (public.can_view_booking(booking_id));
CREATE POLICY p_estimate_items_read ON public.estimate_items FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.booking_estimates e WHERE e.id = estimate_id AND public.can_view_booking(e.booking_id))
);
CREATE POLICY p_estimate_approvals_read ON public.estimate_approvals FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.booking_estimates e WHERE e.id = estimate_id AND public.can_view_booking(e.booking_id))
);

-- Payments: finance staff and the booking's household. Technicians do not see payments.
CREATE POLICY p_payments_read ON public.payments FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'payments.view') OR public.is_booking_resident(booking_id)
);
CREATE POLICY p_payment_transactions_read ON public.payment_transactions FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'payments.view')
  OR EXISTS (SELECT 1 FROM public.payments p WHERE p.id = payment_id AND public.is_booking_resident(p.booking_id))
);
CREATE POLICY p_payment_receipts_read ON public.payment_receipts FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'payments.view')
  OR EXISTS (SELECT 1 FROM public.payments p WHERE p.id = payment_id AND public.is_booking_resident(p.booking_id))
);
CREATE POLICY p_refunds_read ON public.refunds FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'payments.view')
  OR EXISTS (SELECT 1 FROM public.payments p WHERE p.id = payment_id AND public.is_booking_resident(p.booking_id))
);

CREATE POLICY p_reviews_read ON public.reviews FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'reports.view') OR public.has_permission(society_id, 'bookings.view_all')
  OR public.is_booking_resident(booking_id)
  OR technician_id = public.current_technician_id(society_id)
);

CREATE POLICY p_complaints_read ON public.complaints FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'complaints.view')
  OR raised_by_member_id = public.current_member_id(society_id)
);
CREATE POLICY p_complaint_history_read ON public.complaint_history FOR SELECT TO authenticated USING (
  public.has_permission(society_id, 'complaints.view')
  OR (resident_visible AND EXISTS (
    SELECT 1 FROM public.complaints c WHERE c.id = complaint_id AND c.raised_by_member_id = public.current_member_id(c.society_id)))
);

-- Notifications: strictly own.
CREATE POLICY p_notifications_read ON public.notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY p_notifications_mark_read ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY p_notification_preferences_own ON public.notification_preferences FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- service_role bypasses RLS; society_counters and notification_delivery_logs have no
-- authenticated policies at all (deny by default).

-- ---------------------------------------------------------------------------
-- Storage: private bucket, path = <society_id>/<booking_id>/<uuid>.<ext>
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('booking-media', 'booking-media', false, 8388608, ARRAY['image/jpeg','image/png','image/webp','image/heic'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.tt_storage_booking_id(p_name text)
RETURNS uuid LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE v text[] := string_to_array(p_name, '/');
BEGIN
  IF array_length(v, 1) <> 3 THEN RETURN NULL; END IF;
  RETURN v[2]::uuid;
EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.tt_storage_society_id(p_name text)
RETURNS uuid LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE v text[] := string_to_array(p_name, '/');
BEGIN
  IF array_length(v, 1) <> 3 THEN RETURN NULL; END IF;
  RETURN v[1]::uuid;
EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;
END $$;
GRANT EXECUTE ON FUNCTION public.tt_storage_booking_id(text), public.tt_storage_society_id(text) TO authenticated;

DROP POLICY IF EXISTS p_booking_media_read ON storage.objects;
CREATE POLICY p_booking_media_read ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'booking-media'
  AND EXISTS (SELECT 1 FROM public.bookings b
              WHERE b.id = public.tt_storage_booking_id(name)
                AND b.society_id = public.tt_storage_society_id(name)
                AND public.can_view_booking(b.id))
);
DROP POLICY IF EXISTS p_booking_media_insert ON storage.objects;
CREATE POLICY p_booking_media_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'booking-media'
  AND EXISTS (SELECT 1 FROM public.bookings b
              WHERE b.id = public.tt_storage_booking_id(name)
                AND b.society_id = public.tt_storage_society_id(name)
                AND b.status NOT IN ('closed', 'cancelled')
                AND (public.is_booking_resident(b.id) OR public.is_booking_technician(b.id)
                     OR public.has_permission(b.society_id, 'bookings.manage')))
);
-- No UPDATE/DELETE policies: uploaded evidence is immutable for API users.
