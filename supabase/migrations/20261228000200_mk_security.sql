-- =============================================================================
-- Tap & Toggle marketplace — 3/6 Security: permissions, roles, seed catalogue,
-- authorisation helpers, grants, RLS, storage, sign-up trigger.
--
-- Rules
--  * Every table has RLS on. anon only reads the public catalogue.
--  * Policies call helpers (has_permission, can_view_booking, …), never role
--    names, so staff roles stay configurable.
--  * Helpers are SECURITY DEFINER with a pinned search_path.
-- =============================================================================

INSERT INTO public.permissions(key, description) VALUES
  ('bookings.view_all',  'See every job'),
  ('bookings.manage',    'Change job status, reschedule, cancel'),
  ('bookings.assign',    'Assign or reassign a Pro by hand'),
  ('notes.manage',       'Read and write internal job notes'),
  ('customers.view',     'See customer details and addresses'),
  ('pros.view',          'See Pro profiles, documents and performance'),
  ('pros.approve',       'Approve, reject, suspend and reinstate Pros'),
  ('services.manage',    'Manage the service catalogue'),
  ('pricing.manage',     'Manage prices'),
  ('areas.manage',       'Manage serviceable pincodes'),
  ('payments.view',      'See payments'),
  ('payments.record',    'Record payments and change amounts due'),
  ('payments.refund',    'Void payments and record refunds'),
  ('complaints.view',    'See complaints'),
  ('complaints.manage',  'Handle complaints and book revisits'),
  ('reports.view',       'See reports and export data'),
  ('audit.view',         'See the audit log'),
  ('settings.manage',    'Change business settings and holidays'),
  ('staff.manage',       'Add staff and manage roles')
ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;

INSERT INTO public.roles(key, name, description, is_system) VALUES
  ('super_admin', 'Super admin', 'Full control', true),
  ('operations',  'Operations',  'Runs jobs and Pros day to day', true),
  ('support',     'Support',     'Helps customers; handles complaints', true),
  ('finance',     'Finance',     'Payments, refunds and reports', true)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.role_permissions(role_id, permission_key)
SELECT r.id, p.key FROM public.roles r CROSS JOIN public.permissions p WHERE r.key = 'super_admin'
ON CONFLICT DO NOTHING;
INSERT INTO public.role_permissions(role_id, permission_key)
SELECT r.id, p FROM public.roles r CROSS JOIN unnest(ARRAY[
  'bookings.view_all','bookings.manage','bookings.assign','notes.manage','customers.view','pros.view','pros.approve',
  'complaints.view','complaints.manage','payments.view','reports.view'
]) p WHERE r.key = 'operations' ON CONFLICT DO NOTHING;
INSERT INTO public.role_permissions(role_id, permission_key)
SELECT r.id, p FROM public.roles r CROSS JOIN unnest(ARRAY[
  'bookings.view_all','bookings.manage','notes.manage','customers.view','pros.view','complaints.view','complaints.manage','payments.view'
]) p WHERE r.key = 'support' ON CONFLICT DO NOTHING;
INSERT INTO public.role_permissions(role_id, permission_key)
SELECT r.id, p FROM public.roles r CROSS JOIN unnest(ARRAY[
  'bookings.view_all','customers.view','payments.view','payments.record','payments.refund','reports.view'
]) p WHERE r.key = 'finance' ON CONFLICT DO NOTHING;

-- Starter catalogue. Staff can rename, hide or extend it. No prices are seeded:
-- the operator sets them before going live.
WITH cats(slug, name, icon, ord, emergency, mins, descr, subs) AS (VALUES
  ('electrician', 'Electrician', 'zap', 1, true, 60, 'Lights, switches, fans, wiring and MCBs',
    ARRAY['Light not working','Switchboard issue','Fan repair','Wiring issue','MCB tripping','New installation']),
  ('plumber', 'Plumber', 'droplets', 2, true, 60, 'Leaks, blockages, taps, flush and fittings',
    ARRAY['Tap leakage','Bathroom leakage','Blocked drain','Flush repair','Low water pressure','Pipe leakage','New installation']),
  ('carpenter', 'Carpenter', 'hammer', 3, false, 90, 'Doors, locks, hinges and furniture',
    ARRAY['Door or hinge repair','Lock repair','Furniture repair','Cabinet or drawer issue','New fitting']),
  ('ac-service', 'AC Service', 'air-vent', 4, false, 90, 'Servicing, cooling issues and installation',
    ARRAY['AC not cooling','Water leaking from AC','General service','Gas refill','Installation or uninstallation']),
  ('appliance-repair', 'Appliance Repair', 'washing-machine', 5, false, 90, 'Washing machines, fridges, geysers and more',
    ARRAY['Washing machine','Refrigerator','Microwave','Geyser','Water purifier']),
  ('painting', 'Painting', 'paint-roller', 6, false, 240, 'Touch-ups, rooms and damp patches',
    ARRAY['Touch-up','Single room','Damp or seepage patch','Full home']),
  ('pest-control', 'Pest Control', 'bug', 7, false, 120, 'Cockroaches, termites, bed bugs and rodents',
    ARRAY['Cockroaches','Termites','Bed bugs','Mosquitoes','Rodents']),
  ('handyman', 'Handyman', 'wrench', 8, false, 60, 'Drilling, mounting and small fixes',
    ARRAY['Drilling or mounting','Curtain rod or fixture','Tile repair','Minor masonry'])
), ins AS (
  INSERT INTO public.service_categories(slug, name, icon, display_order, allow_emergency, estimated_duration_minutes, description)
  SELECT slug, name, icon, ord, emergency, mins, descr FROM cats
  ON CONFLICT (slug) DO NOTHING
  RETURNING id, slug
)
INSERT INTO public.service_subcategories(category_id, name, display_order, is_other)
SELECT ins.id, s.name, s.ord::int, false
FROM ins JOIN cats ON cats.slug = ins.slug
CROSS JOIN LATERAL unnest(cats.subs) WITH ORDINALITY AS s(name, ord)
UNION ALL
SELECT ins.id, 'Something else', 99, true FROM ins
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Authorisation helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = auth.uid() AND is_active);
$$;

CREATE OR REPLACE FUNCTION public.has_permission(p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_members s
    JOIN public.staff_roles sr ON sr.user_id = s.user_id
    JOIN public.role_permissions rp ON rp.role_id = sr.role_id
    WHERE s.user_id = auth.uid() AND s.is_active AND rp.permission_key = p_permission
  );
$$;

CREATE OR REPLACE FUNCTION public.my_permissions()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(DISTINCT rp.permission_key ORDER BY rp.permission_key), '{}')
  FROM public.staff_members s
  JOIN public.staff_roles sr ON sr.user_id = s.user_id
  JOIN public.role_permissions rp ON rp.role_id = sr.role_id
  WHERE s.user_id = auth.uid() AND s.is_active;
$$;

CREATE OR REPLACE FUNCTION public.current_pro_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.pros WHERE user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_approved_pro_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.pros WHERE user_id = auth.uid() AND status = 'approved';
$$;

CREATE OR REPLACE FUNCTION public.is_booking_customer(p_booking_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.bookings WHERE id = p_booking_id AND customer_id = auth.uid());
$$;

-- The Pro currently holding the job. A Pro loses access when the job is
-- reassigned or released (closed jobs stay visible to the Pro who did them).
CREATE OR REPLACE FUNCTION public.is_booking_pro(p_booking_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.bookings b JOIN public.pros p ON p.id = b.pro_id
    WHERE b.id = p_booking_id AND p.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_booking(p_booking_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_booking_customer(p_booking_id) OR public.is_booking_pro(p_booking_id)
      OR public.has_permission('bookings.view_all');
$$;

CREATE OR REPLACE FUNCTION public.can_view_profile(p_profile_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_profile_id = auth.uid()
      OR public.has_permission('customers.view') OR public.has_permission('pros.view')
      OR public.has_permission('bookings.view_all') OR public.has_permission('staff.manage');
$$;

-- Great-circle distance in km.
CREATE OR REPLACE FUNCTION public.tt_distance_km(lat1 numeric, lng1 numeric, lat2 numeric, lng2 numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN lat1 IS NULL OR lat2 IS NULL THEN NULL ELSE round((6371 * 2 * asin(sqrt(
    power(sin(radians((lat2 - lat1)::float8) / 2), 2)
    + cos(radians(lat1::float8)) * cos(radians(lat2::float8)) * power(sin(radians((lng2 - lng1)::float8) / 2), 2)
  )))::numeric, 2) END;
$$;

-- Users holding a staff permission (for notification fan-out).
CREATE OR REPLACE FUNCTION public.tt_users_with_permission(p_permission text)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT s.user_id FROM public.staff_members s
  JOIN public.staff_roles sr ON sr.user_id = s.user_id
  JOIN public.role_permissions rp ON rp.role_id = sr.role_id
  WHERE s.is_active AND rp.permission_key = p_permission;
$$;

REVOKE ALL ON FUNCTION public.is_staff(), public.has_permission(text), public.my_permissions(), public.current_pro_id(),
  public.current_approved_pro_id(), public.is_booking_customer(uuid), public.is_booking_pro(uuid), public.can_view_booking(uuid),
  public.can_view_profile(uuid), public.tt_users_with_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff(), public.has_permission(text), public.my_permissions(), public.current_pro_id(),
  public.current_approved_pro_id(), public.is_booking_customer(uuid), public.is_booking_pro(uuid), public.can_view_booking(uuid),
  public.can_view_profile(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.tt_users_with_permission(text), public.tt_audit(text, text, uuid, jsonb) FROM authenticated;
REVOKE ALL ON FUNCTION public.tt_touch_updated(), public.tt_set_created_by(), public.tt_add_audit_columns_triggers(regclass),
  public.tt_prevent_mutation() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Sign-up: every auth user gets a profile.
-- ---------------------------------------------------------------------------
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
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tt_handle_auth_user() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_tt_auth_user_created ON auth.users;
CREATE TRIGGER trg_tt_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.tt_handle_auth_user();
DROP TRIGGER IF EXISTS trg_tt_auth_user_verified ON auth.users;
CREATE TRIGGER trg_tt_auth_user_verified AFTER UPDATE OF email, phone ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.tt_handle_auth_user();

-- The last active super admin cannot be removed or deactivated.
CREATE OR REPLACE FUNCTION public.tt_protect_last_super_admin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_left integer;
BEGIN
  SELECT count(*) INTO v_left FROM public.staff_members s
  JOIN public.staff_roles sr ON sr.user_id = s.user_id JOIN public.roles r ON r.id = sr.role_id
  WHERE r.key = 'super_admin' AND s.is_active;
  IF v_left = 0 AND pg_trigger_depth() = 1 THEN
    RAISE EXCEPTION 'At least one active super admin is required.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.tt_protect_last_super_admin() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_protect_last_super_admin ON public.staff_roles;
CREATE CONSTRAINT TRIGGER trg_protect_last_super_admin AFTER DELETE ON public.staff_roles
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.tt_protect_last_super_admin();
DROP TRIGGER IF EXISTS trg_protect_last_super_admin_member ON public.staff_members;
CREATE CONSTRAINT TRIGGER trg_protect_last_super_admin_member AFTER UPDATE OF is_active ON public.staff_members
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.is_active AND NOT NEW.is_active)
  EXECUTE FUNCTION public.tt_protect_last_super_admin();

-- ---------------------------------------------------------------------------
-- Session context for the app shell.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_context()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'profile', (SELECT jsonb_build_object('id', p.id, 'full_name', p.full_name, 'email', p.email, 'phone', p.phone)
                FROM public.profiles p WHERE p.id = auth.uid()),
    'is_staff', public.is_staff(),
    'permissions', to_jsonb(public.my_permissions()),
    'pro', (SELECT jsonb_build_object('id', id, 'status', status, 'availability', availability, 'full_name', full_name)
            FROM public.pros WHERE user_id = auth.uid()),
    'addresses', (SELECT count(*) FROM public.addresses WHERE user_id = auth.uid() AND deleted_at IS NULL)
  );
$$;
REVOKE ALL ON FUNCTION public.my_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_context() TO authenticated;

-- ---------------------------------------------------------------------------
-- Grants (v1 hardening revoked the defaults, so every grant is explicit)
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles','permissions','roles','role_permissions','staff_members','staff_roles','app_settings','holidays',
    'ref_counters','audit_logs','service_areas','addresses','service_categories','service_subcategories',
    'service_pricing','pros','pro_skills','pro_documents','pro_leaves','bookings','booking_pro_exclusions',
    'booking_status_history','booking_attachments','booking_internal_notes','pro_locations','booking_estimates',
    'estimate_items','estimate_approvals','payments','payment_transactions','payment_receipts','refunds','reviews',
    'complaints','complaint_history','notifications','notification_preferences','notification_delivery_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

GRANT SELECT ON public.service_categories, public.service_subcategories, public.service_pricing TO anon;
GRANT SELECT ON
  public.profiles, public.permissions, public.roles, public.role_permissions, public.staff_members, public.staff_roles,
  public.app_settings, public.holidays, public.audit_logs, public.service_areas, public.addresses,
  public.service_categories, public.service_subcategories, public.service_pricing, public.pros, public.pro_skills,
  public.pro_documents, public.pro_leaves, public.bookings, public.booking_status_history, public.booking_attachments,
  public.booking_internal_notes, public.pro_locations, public.booking_estimates, public.estimate_items,
  public.estimate_approvals, public.payments, public.payment_transactions, public.payment_receipts, public.refunds,
  public.reviews, public.complaints, public.complaint_history, public.notifications, public.notification_preferences
TO authenticated;

-- Direct writes only on configuration tables (still RLS-checked).
GRANT INSERT, UPDATE, DELETE ON
  public.holidays, public.service_areas, public.service_categories, public.service_subcategories, public.service_pricing,
  public.role_permissions, public.staff_roles, public.pro_leaves, public.notification_preferences
TO authenticated;
GRANT INSERT, UPDATE (name, description) ON public.roles TO authenticated;
GRANT UPDATE (is_active, title) ON public.staff_members TO authenticated;
GRANT UPDATE (business_name, support_phone, support_email, working_days, work_start, work_end, slot_minutes,
  max_bookings_per_slot, booking_horizon_days, emergency_enabled, cancel_cutoff_hours, reschedule_cutoff_hours,
  unclaimed_alert_minutes, revisit_offer_minutes, default_radius_km, max_radius_km, max_active_jobs_per_pro)
  ON public.app_settings TO authenticated;
GRANT UPDATE (full_name, avatar_path) ON public.profiles TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- ---------------------------------------------------------------------------
-- RLS policies
-- ---------------------------------------------------------------------------
CREATE POLICY p_profiles_read ON public.profiles FOR SELECT TO authenticated USING (public.can_view_profile(id));
CREATE POLICY p_profiles_update_self ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());

CREATE POLICY p_permissions_read ON public.permissions FOR SELECT TO authenticated USING (public.is_staff());
CREATE POLICY p_roles_read ON public.roles FOR SELECT TO authenticated USING (public.is_staff());
CREATE POLICY p_roles_write ON public.roles FOR ALL TO authenticated
  USING (public.has_permission('staff.manage')) WITH CHECK (public.has_permission('staff.manage'));
CREATE POLICY p_role_permissions_read ON public.role_permissions FOR SELECT TO authenticated USING (public.is_staff());
CREATE POLICY p_role_permissions_write ON public.role_permissions FOR ALL TO authenticated
  USING (public.has_permission('staff.manage')
         AND NOT EXISTS (SELECT 1 FROM public.roles r WHERE r.id = role_id AND r.key = 'super_admin'))
  WITH CHECK (public.has_permission('staff.manage')
         AND NOT EXISTS (SELECT 1 FROM public.roles r WHERE r.id = role_id AND r.key = 'super_admin'));
CREATE POLICY p_staff_members_read ON public.staff_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_permission('staff.manage'));
CREATE POLICY p_staff_members_update ON public.staff_members FOR UPDATE TO authenticated
  USING (public.has_permission('staff.manage') AND user_id <> auth.uid())
  WITH CHECK (public.has_permission('staff.manage') AND user_id <> auth.uid());
CREATE POLICY p_staff_roles_read ON public.staff_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_permission('staff.manage'));
CREATE POLICY p_staff_roles_write ON public.staff_roles FOR ALL TO authenticated
  USING (public.has_permission('staff.manage') AND user_id <> auth.uid())
  WITH CHECK (public.has_permission('staff.manage') AND user_id <> auth.uid());

CREATE POLICY p_app_settings_read ON public.app_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY p_app_settings_write ON public.app_settings FOR UPDATE TO authenticated
  USING (public.has_permission('settings.manage')) WITH CHECK (public.has_permission('settings.manage'));
CREATE POLICY p_holidays_read ON public.holidays FOR SELECT TO authenticated USING (true);
CREATE POLICY p_holidays_write ON public.holidays FOR ALL TO authenticated
  USING (public.has_permission('settings.manage')) WITH CHECK (public.has_permission('settings.manage'));

CREATE POLICY p_audit_logs_read ON public.audit_logs FOR SELECT TO authenticated USING (public.has_permission('audit.view'));

CREATE POLICY p_service_areas_read ON public.service_areas FOR SELECT TO authenticated
  USING (is_active OR public.has_permission('areas.manage'));
CREATE POLICY p_service_areas_write ON public.service_areas FOR ALL TO authenticated
  USING (public.has_permission('areas.manage')) WITH CHECK (public.has_permission('areas.manage'));

CREATE POLICY p_addresses_read ON public.addresses FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_permission('customers.view'));

-- Catalogue: everyone (including anon) reads active entries; managers read all.
CREATE POLICY p_service_categories_public ON public.service_categories FOR SELECT TO anon USING (is_active);
CREATE POLICY p_service_categories_read ON public.service_categories FOR SELECT TO authenticated
  USING (is_active OR public.has_permission('services.manage') OR public.has_permission('pricing.manage'));
CREATE POLICY p_service_categories_write ON public.service_categories FOR ALL TO authenticated
  USING (public.has_permission('services.manage')) WITH CHECK (public.has_permission('services.manage'));
CREATE POLICY p_service_subcategories_public ON public.service_subcategories FOR SELECT TO anon USING (is_active);
CREATE POLICY p_service_subcategories_read ON public.service_subcategories FOR SELECT TO authenticated
  USING (is_active OR public.has_permission('services.manage') OR public.has_permission('pricing.manage'));
CREATE POLICY p_service_subcategories_write ON public.service_subcategories FOR ALL TO authenticated
  USING (public.has_permission('services.manage')) WITH CHECK (public.has_permission('services.manage'));
CREATE POLICY p_service_pricing_public ON public.service_pricing FOR SELECT TO anon USING (is_active);
CREATE POLICY p_service_pricing_read ON public.service_pricing FOR SELECT TO authenticated
  USING (is_active OR public.has_permission('pricing.manage'));
CREATE POLICY p_service_pricing_write ON public.service_pricing FOR ALL TO authenticated
  USING (public.has_permission('pricing.manage')) WITH CHECK (public.has_permission('pricing.manage'));

-- Pros: a Pro sees their own record; staff with pros.view see all. Customers
-- get a limited "Pro card" through booking_pro_card(), never the raw row
-- (which holds the Pro's base location).
CREATE POLICY p_pros_read ON public.pros FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_permission('pros.view') OR public.has_permission('bookings.assign'));
CREATE POLICY p_pro_skills_read ON public.pro_skills FOR SELECT TO authenticated
  USING (pro_id = public.current_pro_id() OR public.has_permission('pros.view') OR public.has_permission('bookings.assign'));
CREATE POLICY p_pro_documents_read ON public.pro_documents FOR SELECT TO authenticated
  USING (pro_id = public.current_pro_id() OR public.has_permission('pros.view'));
CREATE POLICY p_pro_leaves_read ON public.pro_leaves FOR SELECT TO authenticated
  USING (pro_id = public.current_pro_id() OR public.has_permission('pros.view') OR public.has_permission('bookings.assign'));
CREATE POLICY p_pro_leaves_insert ON public.pro_leaves FOR INSERT TO authenticated
  WITH CHECK (pro_id = public.current_pro_id() AND starts_on >= current_date - 1);
CREATE POLICY p_pro_leaves_delete ON public.pro_leaves FOR DELETE TO authenticated
  USING (pro_id = public.current_pro_id() AND ends_on >= current_date);

-- Jobs and children: read-only through RLS; writes through RPCs.
CREATE POLICY p_bookings_read ON public.bookings FOR SELECT TO authenticated USING (public.can_view_booking(id));
CREATE POLICY p_booking_status_history_read ON public.booking_status_history FOR SELECT TO authenticated USING (
  public.has_permission('bookings.view_all') OR public.is_booking_pro(booking_id)
  OR (customer_visible AND public.is_booking_customer(booking_id))
);
CREATE POLICY p_booking_attachments_read ON public.booking_attachments FOR SELECT TO authenticated USING (public.can_view_booking(booking_id));
CREATE POLICY p_booking_internal_notes_read ON public.booking_internal_notes FOR SELECT TO authenticated USING (public.has_permission('notes.manage'));
CREATE POLICY p_pro_locations_read ON public.pro_locations FOR SELECT TO authenticated USING (public.can_view_booking(booking_id));

CREATE POLICY p_booking_estimates_read ON public.booking_estimates FOR SELECT TO authenticated USING (public.can_view_booking(booking_id));
CREATE POLICY p_estimate_items_read ON public.estimate_items FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.booking_estimates e WHERE e.id = estimate_id AND public.can_view_booking(e.booking_id))
);
CREATE POLICY p_estimate_approvals_read ON public.estimate_approvals FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.booking_estimates e WHERE e.id = estimate_id AND public.can_view_booking(e.booking_id))
);

CREATE POLICY p_payments_read ON public.payments FOR SELECT TO authenticated USING (
  public.has_permission('payments.view') OR public.is_booking_customer(booking_id) OR public.is_booking_pro(booking_id)
);
CREATE POLICY p_payment_transactions_read ON public.payment_transactions FOR SELECT TO authenticated USING (
  public.has_permission('payments.view') OR EXISTS (
    SELECT 1 FROM public.payments p WHERE p.id = payment_id
    AND (public.is_booking_customer(p.booking_id) OR public.is_booking_pro(p.booking_id)))
);
CREATE POLICY p_payment_receipts_read ON public.payment_receipts FOR SELECT TO authenticated USING (
  public.has_permission('payments.view') OR EXISTS (
    SELECT 1 FROM public.payments p WHERE p.id = payment_id
    AND (public.is_booking_customer(p.booking_id) OR public.is_booking_pro(p.booking_id)))
);
CREATE POLICY p_refunds_read ON public.refunds FOR SELECT TO authenticated USING (
  public.has_permission('payments.view') OR EXISTS (
    SELECT 1 FROM public.payments p WHERE p.id = payment_id AND public.is_booking_customer(p.booking_id))
);

CREATE POLICY p_reviews_read ON public.reviews FOR SELECT TO authenticated USING (
  public.has_permission('pros.view') OR public.has_permission('bookings.view_all') OR public.has_permission('reports.view')
  OR public.is_booking_customer(booking_id) OR pro_id = public.current_pro_id()
);

CREATE POLICY p_complaints_read ON public.complaints FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR public.has_permission('complaints.view'));
CREATE POLICY p_complaint_history_read ON public.complaint_history FOR SELECT TO authenticated USING (
  public.has_permission('complaints.view')
  OR (customer_visible AND EXISTS (SELECT 1 FROM public.complaints c WHERE c.id = complaint_id AND c.customer_id = auth.uid()))
);

CREATE POLICY p_notifications_read ON public.notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY p_notifications_mark_read ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY p_notification_preferences_own ON public.notification_preferences FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ref_counters, booking_pro_exclusions and notification_delivery_logs have no
-- authenticated policies at all (deny by default; service_role bypasses RLS).

-- ---------------------------------------------------------------------------
-- Storage
--   booking-media (private): <booking_id>/<uuid>.<ext>
--   pro-documents (private): <user_id>/<uuid>.<ext>
--   pro-photos    (public):  <user_id>/<file> — a Pro's profile photo, shown
--                            to customers like a business card.
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types) VALUES
  ('booking-media', 'booking-media', false, 8388608, ARRAY['image/jpeg','image/png','image/webp','image/heic']),
  ('pro-documents', 'pro-documents', false, 10485760, ARRAY['image/jpeg','image/png','image/webp','application/pdf']),
  ('pro-photos', 'pro-photos', true, 3145728, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.tt_path_uuid(p_name text, p_part integer)
RETURNS uuid LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE v text[] := string_to_array(p_name, '/');
BEGIN
  IF array_length(v, 1) <> 2 THEN RETURN NULL; END IF;
  RETURN v[p_part]::uuid;
EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;
END $$;
GRANT EXECUTE ON FUNCTION public.tt_path_uuid(text, integer) TO authenticated;

DROP POLICY IF EXISTS p_booking_media_read ON storage.objects;
CREATE POLICY p_booking_media_read ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'booking-media' AND public.can_view_booking(public.tt_path_uuid(name, 1))
);
DROP POLICY IF EXISTS p_booking_media_insert ON storage.objects;
CREATE POLICY p_booking_media_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'booking-media'
  AND EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = public.tt_path_uuid(name, 1)
              AND b.status NOT IN ('closed', 'cancelled')
              AND (public.is_booking_customer(b.id) OR public.is_booking_pro(b.id) OR public.has_permission('bookings.manage')))
);
DROP POLICY IF EXISTS p_pro_documents_read ON storage.objects;
CREATE POLICY p_pro_documents_read ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'pro-documents' AND (public.tt_path_uuid(name, 1) = auth.uid() OR public.has_permission('pros.view'))
);
DROP POLICY IF EXISTS p_pro_documents_insert ON storage.objects;
CREATE POLICY p_pro_documents_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'pro-documents' AND public.tt_path_uuid(name, 1) = auth.uid()
);
DROP POLICY IF EXISTS p_pro_photos_insert ON storage.objects;
CREATE POLICY p_pro_photos_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'pro-photos' AND public.tt_path_uuid(name, 1) = auth.uid()
);
-- No UPDATE/DELETE policies: uploads are immutable for API users.
