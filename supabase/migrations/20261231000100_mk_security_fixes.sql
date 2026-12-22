-- =============================================================================
-- Security fixes found in the December 2026 audit. Safe to re-run.
--  1. tt_audit / tt_finish_delivery were executable by anyone holding the
--     public anon key (REVOKE named anon/authenticated but not PUBLIC).
--  2. Pros could read a customer's full address and phone after the job closed.
--  3. staff.manage could be used to grant yourself or others any permission.
--  4. Unverified phone numbers were copied to profiles with no way to tell.
-- =============================================================================
BEGIN;

-- 1. Internal functions -------------------------------------------------------
REVOKE ALL ON FUNCTION public.tt_audit(text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tt_finish_delivery(uuid, public.delivery_status, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tt_finish_delivery(uuid, public.delivery_status, text, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.tt_tz(), public.tt_local_ts(date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tt_tz(), public.tt_local_ts(date, time) TO authenticated;
-- Pre-UPI signature, no longer called by the app.
DROP FUNCTION IF EXISTS public.save_pro_profile(text, text, text, integer, uuid[], text, text, numeric, numeric, numeric, text[]);

-- 2. Customer contact details -------------------------------------------------
-- The raw booking row holds the address and phone. The Pro may read it only
-- while the job is live (same rule as job_contact); afterwards the Pro app
-- uses pro_jobs(), which returns the area and pincode only.
DROP POLICY IF EXISTS p_bookings_read ON public.bookings;
CREATE POLICY p_bookings_read ON public.bookings FOR SELECT TO authenticated USING (
  customer_id = auth.uid()
  OR public.has_permission('bookings.view_all')
  OR (status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval', 'work_completed')
      AND pro_id = public.current_pro_id())
);

CREATE OR REPLACE FUNCTION public.pro_jobs(p_booking_id uuid DEFAULT NULL, p_active boolean DEFAULT NULL, p_limit integer DEFAULT 100)
RETURNS TABLE (
  id uuid, reference text, status public.booking_status, priority public.booking_priority, source public.booking_source,
  description text, category_id uuid, category text, category_icon text, issue text,
  area text, city text, pincode text, preferred_start timestamptz, preferred_end timestamptz,
  pro_id uuid, claimed_at timestamptz, assigned_by_staff boolean, pricing_type public.pricing_type, base_amount numeric,
  revisit_of uuid, cancel_reason text, created_at timestamptz, completed_at timestamptz
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id, b.reference, b.status, b.priority, b.source, b.description, c.id, c.name, c.icon, sc.name,
    b.address->>'area', b.address->>'city', b.pincode, b.preferred_start, b.preferred_end,
    b.pro_id, b.claimed_at, b.assigned_by IS NOT NULL, b.pricing_type, b.base_amount,
    b.revisit_of, b.cancel_reason, b.created_at, b.completed_at
  FROM public.bookings b
  JOIN public.pros p ON p.id = b.pro_id AND p.user_id = auth.uid()
  JOIN public.service_categories c ON c.id = b.category_id
  LEFT JOIN public.service_subcategories sc ON sc.id = b.subcategory_id
  WHERE (p_booking_id IS NULL OR b.id = p_booking_id)
    AND (p_active IS NULL OR p_active = (b.status NOT IN ('closed', 'cancelled')))
  ORDER BY CASE WHEN p_active IS NOT FALSE THEN b.preferred_start END ASC, b.preferred_start DESC
  LIMIT greatest(1, least(coalesce(p_limit, 100), 200));
$$;
REVOKE ALL ON FUNCTION public.pro_jobs(uuid, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pro_jobs(uuid, boolean, integer) TO authenticated;

-- The receipt shows the area; only the customer and staff get the full address.
CREATE OR REPLACE FUNCTION public.receipt_details(p_receipt_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb; v_booking uuid;
BEGIN
  SELECT p.booking_id INTO v_booking FROM public.payment_receipts rc JOIN public.payments p ON p.id = rc.payment_id WHERE rc.id = p_receipt_id;
  IF v_booking IS NULL OR NOT (public.has_permission('payments.view') OR public.is_booking_customer(v_booking) OR public.is_booking_pro(v_booking)) THEN
    RETURN NULL;
  END IF;
  SELECT jsonb_build_object(
    'receipt_number', rc.receipt_number, 'issued_at', rc.issued_at,
    'amount', t.amount, 'method', t.method, 'reference', t.reference, 'paid_at', t.paid_at, 'void', t.status <> 'succeeded',
    'business', jsonb_build_object('name', s.business_name, 'email', s.support_email, 'phone', s.support_phone, 'timezone', s.timezone),
    'booking', jsonb_build_object('reference', b.reference, 'service', c.name, 'issue', sc.name,
      'address', CASE WHEN b.customer_id = auth.uid() OR public.has_permission('payments.view') THEN b.address
        ELSE jsonb_build_object('area', b.address->>'area', 'city', b.address->>'city') END, 'completed_at', b.completed_at),
    'customer', b.address->>'contact_name',
    'pro', pr.full_name,
    'payable', p.amount_payable, 'paid_total', p.amount_paid, 'balance', p.amount_payable - p.amount_paid
  ) INTO r
  FROM public.payment_receipts rc
  JOIN public.payment_transactions t ON t.id = rc.transaction_id
  JOIN public.payments p ON p.id = rc.payment_id
  JOIN public.bookings b ON b.id = p.booking_id
  JOIN public.service_categories c ON c.id = b.category_id
  LEFT JOIN public.service_subcategories sc ON sc.id = b.subcategory_id
  LEFT JOIN public.pros pr ON pr.id = b.pro_id
  CROSS JOIN public.app_settings s
  WHERE rc.id = p_receipt_id;
  RETURN r;
END $$;

-- 3. Staff roles --------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.staff_members s JOIN public.staff_roles sr ON sr.user_id = s.user_id
    JOIN public.roles r ON r.id = sr.role_id WHERE s.user_id = auth.uid() AND s.is_active AND r.key = 'super_admin');
$$;
-- A role may be given or taken only by someone who already holds everything in it.
CREATE OR REPLACE FUNCTION public.can_grant_role(p_role_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin() OR (public.has_permission('staff.manage')
    AND NOT EXISTS (SELECT 1 FROM public.roles WHERE id = p_role_id AND key = 'super_admin')
    AND NOT EXISTS (SELECT 1 FROM public.role_permissions rp WHERE rp.role_id = p_role_id AND NOT public.has_permission(rp.permission_key)));
$$;
CREATE OR REPLACE FUNCTION public.user_is_super_admin(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_permission('staff.manage') AND EXISTS (SELECT 1 FROM public.staff_roles sr JOIN public.roles r ON r.id = sr.role_id
    WHERE sr.user_id = p_user_id AND r.key = 'super_admin');
$$;
REVOKE ALL ON FUNCTION public.is_super_admin(), public.can_grant_role(uuid), public.user_is_super_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin(), public.can_grant_role(uuid), public.user_is_super_admin(uuid) TO authenticated;

DROP POLICY IF EXISTS p_role_permissions_write ON public.role_permissions;
CREATE POLICY p_role_permissions_write ON public.role_permissions FOR ALL TO authenticated
  USING (public.has_permission('staff.manage')
    AND NOT EXISTS (SELECT 1 FROM public.roles r WHERE r.id = role_id AND r.key = 'super_admin')
    AND (public.is_super_admin() OR (public.has_permission(permission_key)
      AND NOT EXISTS (SELECT 1 FROM public.staff_roles sr WHERE sr.role_id = role_permissions.role_id AND sr.user_id = auth.uid()))))
  WITH CHECK (public.has_permission('staff.manage')
    AND NOT EXISTS (SELECT 1 FROM public.roles r WHERE r.id = role_id AND r.key = 'super_admin')
    AND (public.is_super_admin() OR (public.has_permission(permission_key)
      AND NOT EXISTS (SELECT 1 FROM public.staff_roles sr WHERE sr.role_id = role_permissions.role_id AND sr.user_id = auth.uid()))));
DROP POLICY IF EXISTS p_staff_roles_write ON public.staff_roles;
CREATE POLICY p_staff_roles_write ON public.staff_roles FOR ALL TO authenticated
  USING (public.has_permission('staff.manage') AND user_id <> auth.uid() AND public.can_grant_role(role_id))
  WITH CHECK (public.has_permission('staff.manage') AND user_id <> auth.uid() AND public.can_grant_role(role_id));
DROP POLICY IF EXISTS p_staff_members_update ON public.staff_members;
CREATE POLICY p_staff_members_update ON public.staff_members FOR UPDATE TO authenticated
  USING (public.has_permission('staff.manage') AND user_id <> auth.uid() AND (public.is_super_admin() OR NOT public.user_is_super_admin(user_id)))
  WITH CHECK (public.has_permission('staff.manage') AND user_id <> auth.uid() AND (public.is_super_admin() OR NOT public.user_is_super_admin(user_id)));

-- 4. Verified phone -----------------------------------------------------------
-- Set only from auth.users.phone_confirmed_at. Users cannot write it (column
-- grants on profiles allow full_name and avatar_path only).
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz;
CREATE OR REPLACE FUNCTION public.tt_handle_auth_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles(id, email, phone, phone_verified_at, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    CASE WHEN NEW.phone IS NOT NULL AND NEW.phone <> '' THEN '+' || ltrim(NEW.phone, '+') END,
    CASE WHEN NEW.phone IS NOT NULL AND NEW.phone <> '' THEN NEW.phone_confirmed_at END,
    nullif(trim(coalesce(NEW.raw_user_meta_data->>'full_name', '')), '')
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    phone = coalesce(EXCLUDED.phone, public.profiles.phone),
    phone_verified_at = CASE WHEN EXCLUDED.phone IS NULL THEN public.profiles.phone_verified_at ELSE EXCLUDED.phone_verified_at END,
    full_name = coalesce(public.profiles.full_name, EXCLUDED.full_name);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_tt_auth_user_verified ON auth.users;
CREATE TRIGGER trg_tt_auth_user_verified AFTER UPDATE OF email, phone, phone_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.tt_handle_auth_user();
UPDATE public.profiles p SET phone_verified_at = u.phone_confirmed_at FROM auth.users u
WHERE u.id = p.id AND u.phone_confirmed_at IS NOT NULL AND coalesce(u.phone, '') <> ''
  AND ltrim(u.phone, '+') = ltrim(coalesce(p.phone, ''), '+') AND p.phone_verified_at IS NULL;

CREATE OR REPLACE FUNCTION public.my_context()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'profile', (SELECT jsonb_build_object('id', p.id, 'full_name', p.full_name, 'email', p.email, 'phone', p.phone,
                  'phone_verified', p.phone_verified_at IS NOT NULL)
                FROM public.profiles p WHERE p.id = auth.uid()),
    'is_staff', public.is_staff(),
    'permissions', to_jsonb(public.my_permissions()),
    'pro', (SELECT jsonb_build_object('id', id, 'status', status, 'availability', availability, 'full_name', full_name)
            FROM public.pros WHERE user_id = auth.uid()),
    'addresses', (SELECT count(*) FROM public.addresses WHERE user_id = auth.uid() AND deleted_at IS NULL)
  );
$$;

-- A Pro could read staff-only history on their job, including why an earlier
-- Pro gave it up. They now see what the customer sees, notes staff wrote when
-- assigning the job, and their own entries.
DROP POLICY IF EXISTS p_booking_status_history_read ON public.booking_status_history;
CREATE POLICY p_booking_status_history_read ON public.booking_status_history FOR SELECT TO authenticated USING (
  public.has_permission('bookings.view_all')
  OR ((customer_visible OR event = 'assign_note' OR actor_id = auth.uid()) AND public.is_booking_pro(booking_id))
  OR (customer_visible AND public.is_booking_customer(booking_id))
);

COMMIT;
