-- Simple jobs can be approved without waiting for our team. Off until somebody
-- with settings.manage turns it on and picks the problems.
--
-- Nothing about who may get a job changes: the same function finds the Pro and
-- the same function gives the job, with every check it makes for our team. The
-- customer still pays the visit charge before the Pro sets off. Only a new
-- request can be approved this way; after a new time or a cancelled Pro our team
-- decides, as before.

BEGIN;

ALTER TABLE public.app_settings
  ADD COLUMN auto_approve boolean NOT NULL DEFAULT false,
  ADD COLUMN auto_approve_max numeric(10, 2) NOT NULL DEFAULT 500 CHECK (auto_approve_max BETWEEN 1 AND 100000),
  ADD COLUMN auto_approve_known_only boolean NOT NULL DEFAULT true,
  ADD COLUMN auto_approve_issues uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(auto_approve_issues) <= 300);
GRANT UPDATE (auto_approve, auto_approve_max, auto_approve_known_only, auto_approve_issues) ON public.app_settings TO authenticated;

-- Nobody on our team approved it, and no Pro claimed it: the reports need to tell.
ALTER TABLE public.bookings ADD COLUMN auto_approved boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- 1. May this request skip our team? Any doubt means no.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.tt_auto_ok(p_customer uuid, p_issue uuid, p_text text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.app_settings s
    JOIN public.service_subcategories i ON i.id = p_issue AND i.is_active AND NOT i.is_other
    CROSS JOIN LATERAL public.tt_price_for(i.category_id, i.id) p
    WHERE s.id AND s.auto_approve AND i.id = ANY (s.auto_approve_issues)
      AND p.pricing_type = 'fixed' AND p.amount > 0 AND p.amount <= s.auto_approve_max
      -- Somebody has to read these: danger, or a language this list can't check.
      AND coalesce(p_text, '') !~* '\m(gas|spark\w*|fire|smok\w*|burn\w*|shock\w*|bleed\w*|injur\w*|flood\w*|danger\w*|explo\w*|aag|dhua\w*|karant|current)\M'
      AND coalesce(p_text, '') !~ '[ऀ-෿]'
      AND (NOT s.auto_approve_known_only OR EXISTS (SELECT 1 FROM public.bookings k WHERE k.customer_id = p_customer AND k.status = 'closed' AND k.pro_id IS NOT NULL))
      -- One unpaid visit at a time, so nobody can fill the Pros' day for free.
      AND NOT EXISTS (SELECT 1 FROM public.bookings u WHERE u.customer_id = p_customer AND u.status NOT IN ('closed', 'cancelled') AND u.visit_payment_status IN ('due', 'checking'))
      AND NOT EXISTS (SELECT 1 FROM public.complaints c WHERE c.customer_id = p_customer AND c.status NOT IN ('resolved', 'rejected'))
      -- Our own team can't approve their own jobs, so this doesn't either.
      AND NOT EXISTS (SELECT 1 FROM public.staff_members m WHERE m.user_id = p_customer AND m.is_active));
$$;

-- What the last page of the booking form may promise. Only about the caller.
CREATE FUNCTION public.may_auto_approve(p_issue uuid, p_text text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT auth.uid() IS NOT NULL AND length(coalesce(p_text, '')) <= 2000 AND public.tt_auto_ok(auth.uid(), p_issue, p_text);
$$;

-- ---------------------------------------------------------------------------
-- 2. Giving the job: one function for our team and for this, not two
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.tt_patch(p_fn regprocedure, VARIADIC p_pairs text[]) RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v text := pg_get_functiondef(p_fn); i integer;
BEGIN
  FOR i IN 1 .. cardinality(p_pairs) BY 2 LOOP
    IF position(p_pairs[i] IN v) = 0 THEN RAISE EXCEPTION '% does not contain: %', p_fn, p_pairs[i]; END IF;
    v := replace(v, p_pairs[i], p_pairs[i + 1]);
  END LOOP;
  EXECUTE v;
END $$;

SELECT public.tt_patch('public.assign_booking(uuid, uuid, text)'::regprocedure,
  'FUNCTION public.assign_booking(p_booking_id uuid, p_pro_id uuid, p_note text DEFAULT NULL::text)', 'FUNCTION public.tt_give_booking(p_booking_id uuid, p_pro_id uuid, p_note text, p_auto boolean)',
  'IF NOT public.has_permission(''bookings.assign'')', 'IF NOT p_auto AND NOT public.has_permission(''bookings.assign'')',
  'IF b.customer_id = auth.uid() THEN', 'IF NOT p_auto AND b.customer_id = auth.uid() THEN',
  'assigned_by = auth.uid()', 'assigned_by = CASE WHEN NOT p_auto THEN auth.uid() END, auto_approved = p_auto',
  'b, v_from, CASE WHEN v_prev IS NULL', 'b, v_from, CASE WHEN p_auto THEN ''auto_approved'' WHEN v_prev IS NULL',
  'tt_audit(CASE WHEN v_from = ''open''', 'tt_audit(CASE WHEN p_auto THEN ''booking.auto_approved'' WHEN v_from = ''open''');
REVOKE ALL ON FUNCTION public.tt_give_booking(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.assign_booking(p_booking_id uuid, p_pro_id uuid, p_note text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT public.tt_give_booking(p_booking_id, p_pro_id, p_note, false); $$;

SELECT public.tt_patch('public.tt_auto_assign(uuid, text)'::regprocedure,
  'FUNCTION public.tt_auto_assign(p_booking_id uuid, p_note text)', 'FUNCTION public.tt_auto_assign(p_booking_id uuid, p_note text, p_auto boolean)',
  'public.assign_booking(p_booking_id, x, p_note)', 'public.tt_give_booking(p_booking_id, x, p_note, p_auto)');
REVOKE ALL ON FUNCTION public.tt_auto_assign(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.tt_auto_assign(p_booking_id uuid, p_note text) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT public.tt_auto_assign(p_booking_id, p_note, false); $$;

-- True when the job has a Pro. Whatever goes wrong, the request itself is safe:
-- it waits for our team, as every request did before.
CREATE FUNCTION public.tt_try_auto_approve(p_booking_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.bookings%ROWTYPE; v_rate text; v_pro text; v_due boolean;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF b.status IS DISTINCT FROM 'open' OR b.flow <> 2 OR b.priority <> 'normal' OR b.revisit_of IS NOT NULL OR NOT public.tt_auto_ok(b.customer_id, b.subcategory_id, b.description) THEN RETURN false; END IF;
  IF public.tt_auto_assign(b.id, NULL, true) IS NULL THEN RETURN false; END IF;
  -- tt_notify leaves out whoever caused it, and here that is the customer.
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  SELECT full_name INTO v_pro FROM public.pros WHERE id = b.pro_id;
  SELECT reference INTO v_rate FROM public.bookings WHERE id = public.tt_rating_due(b.id);
  v_due := b.visit_payment_status = 'due';
  INSERT INTO public.notifications(user_id, event, title, body, link, entity, entity_id, dedupe_key)
  VALUES (b.customer_id, 'booking.assigned',
    b.reference || CASE WHEN v_rate IS NOT NULL THEN ': approved. Rate your last visit to continue' WHEN v_due THEN ': approved. Pay ₹' || trim_scale(b.visit_fee) || ' to confirm the visit' ELSE ': your Pro is ' || v_pro END,
    v_pro || ' will visit ' || public.tt_fmt_when(b.preferred_start) || '.' || CASE WHEN v_rate IS NOT NULL THEN ' First rate ' || v_rate || '. It takes a few seconds.' ELSE '' END
      || CASE WHEN v_due THEN ' They set off once your UPI payment is confirmed.' ELSE '' END,
    '/app/jobs/' || b.id, 'bookings', b.id, 'booking.auto_approved:' || b.id)
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
  RETURN true;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'auto approval of % left to the team: %', p_booking_id, SQLERRM;
  RETURN false;
END $$;

SELECT public.tt_patch(p.oid::regprocedure,
  'PERFORM public.tt_booking_history(b, NULL, ''created'', NULL);', 'PERFORM public.tt_booking_history(b, NULL, ''created'', NULL);
  IF public.tt_try_auto_approve(b.id) THEN
    PERFORM public.tt_audit(''booking.created'', ''bookings'', b.id, jsonb_build_object(''reference'', v_ref, ''priority'', p_priority));
    RETURN jsonb_build_object(''id'', b.id, ''reference'', v_ref, ''approved'', true);
  END IF;')
FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'create_booking';

-- ---------------------------------------------------------------------------
-- 3. Afterwards
-- ---------------------------------------------------------------------------
-- Back to waiting means our team decides.
SELECT public.tt_patch('public.tt_reopen_booking'::regproc::regprocedure, 'assigned_by = NULL,', 'assigned_by = NULL, auto_approved = false,');
-- "Claimed" is for jobs a Pro took by themselves, in the old flow.
SELECT public.tt_patch('public.report_summary'::regproc::regprocedure,
  'AND assigned_by IS NULL', 'AND assigned_by IS NULL AND NOT auto_approved', 'AND c.assigned_by IS NULL', 'AND c.assigned_by IS NULL AND NOT c.auto_approved',
  '''assigned_by_staff'',', '''auto_approved'', (SELECT count(*) FROM created WHERE auto_approved), ''assigned_by_staff'',',
  'FROM created WHERE approved_at IS NOT NULL)', 'FROM created WHERE approved_at IS NOT NULL AND NOT auto_approved)');

DROP FUNCTION public.tt_patch(regprocedure, text[]);
REVOKE ALL ON FUNCTION public.tt_auto_ok(uuid, uuid, text), public.tt_try_auto_approve(uuid), public.may_auto_approve(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.may_auto_approve(uuid, text) TO authenticated;

COMMIT;
