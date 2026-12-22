-- =============================================================================
-- Visit charge: a fixed amount per visit, owed once the Pro has actually
-- reached the customer. Amounts and the internal split are always read from
-- visit_fee_config on the server and copied onto the fee when it is raised.
--
--   claimed    Pro marked arrival; customer has not confirmed yet
--   confirmed  arrival proven (customer's code, customer tap, customer acting
--              on the visit, online payment, location match after 24 h, staff)
--   disputed   customer says nobody came; not payable until staff decide
--   waived     staff cancelled it before any money was taken
--   refunded   staff returned it after it was paid
--
-- visit_fee_entries is the append-only ledger. It holds a balance only for
-- confirmed fees; every correction is a new reversing row.
-- =============================================================================
BEGIN;

DO $$ BEGIN CREATE TYPE public.visit_fee_status AS ENUM ('claimed', 'confirmed', 'disputed', 'waived', 'refunded');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.visit_fees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE RESTRICT,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  platform_paise integer NOT NULL CHECK (platform_paise >= 0),
  pro_paise integer NOT NULL CHECK (pro_paise >= 0),
  status public.visit_fee_status NOT NULL DEFAULT 'claimed',
  arrived_at timestamptz NOT NULL DEFAULT now(),
  arrival_marked_by uuid,
  arrival_lat numeric(9,6),
  arrival_lng numeric(9,6),
  arrival_accuracy_m integer,
  distance_m integer,
  location_check text NOT NULL DEFAULT 'none' CHECK (location_check IN ('none', 'match', 'far', 'no_pin')),
  confirmed_at timestamptz,
  confirmed_by uuid,
  confirm_method text CHECK (confirm_method IN ('code', 'customer', 'implied', 'payment', 'location', 'staff')),
  disputed_at timestamptz,
  dispute_reason text,
  resolved_at timestamptz,
  resolved_by uuid,
  resolution_note text,
  review_alerted_at timestamptz,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (platform_paise + pro_paise = amount_paise),
  CHECK (status <> 'confirmed' OR (confirmed_at IS NOT NULL AND confirm_method IS NOT NULL)),
  CHECK (status <> 'disputed' OR disputed_at IS NOT NULL),
  CHECK (status NOT IN ('waived', 'refunded') OR resolved_at IS NOT NULL)
);
-- At most one live fee per booking. A waived false arrival does not stop the
-- next Pro's genuine visit from being charged.
CREATE UNIQUE INDEX IF NOT EXISTS uq_visit_fees_live ON public.visit_fees(booking_id) WHERE status NOT IN ('waived', 'refunded');
CREATE INDEX IF NOT EXISTS idx_visit_fees_status ON public.visit_fees(status, arrived_at DESC);
CREATE INDEX IF NOT EXISTS idx_visit_fees_pro ON public.visit_fees(pro_id, arrived_at DESC);
DROP TRIGGER IF EXISTS trg_touch_updated ON public.visit_fees;
CREATE TRIGGER trg_touch_updated BEFORE UPDATE ON public.visit_fees FOR EACH ROW EXECUTE FUNCTION public.tt_touch_updated();

CREATE TABLE IF NOT EXISTS public.visit_fee_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  visit_fee_id uuid NOT NULL REFERENCES public.visit_fees(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('accrual', 'reversal')),
  platform_paise integer NOT NULL,
  pro_paise integer NOT NULL,
  note text,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (CASE kind WHEN 'accrual' THEN platform_paise >= 0 AND pro_paise >= 0 ELSE platform_paise <= 0 AND pro_paise <= 0 END)
);
CREATE INDEX IF NOT EXISTS idx_visit_fee_entries_fee ON public.visit_fee_entries(visit_fee_id);
DROP TRIGGER IF EXISTS trg_visit_fee_entries_append_only ON public.visit_fee_entries;
CREATE TRIGGER trg_visit_fee_entries_append_only BEFORE UPDATE OR DELETE ON public.visit_fee_entries
  FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

-- The customer reads this code to the Pro at the door. Pros cannot select it.
CREATE TABLE IF NOT EXISTS public.booking_arrival_codes (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[0-9]{4}$'),
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['visit_fees', 'visit_fee_entries', 'booking_arrival_codes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO service_role;

INSERT INTO public.permissions(key, description) VALUES
  ('visit_fees.manage', 'See visit charges and settle arrival disputes') ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO public.role_permissions(role_id, permission_key)
SELECT id, 'visit_fees.manage' FROM public.roles WHERE key IN ('super_admin', 'operations', 'finance') ON CONFLICT DO NOTHING;

-- Raw rows hold the split, so only staff who settle fees can select them.
GRANT SELECT ON public.visit_fees, public.visit_fee_entries TO authenticated;
DROP POLICY IF EXISTS p_visit_fees_staff ON public.visit_fees;
CREATE POLICY p_visit_fees_staff ON public.visit_fees FOR SELECT TO authenticated USING (public.has_permission('visit_fees.manage'));
DROP POLICY IF EXISTS p_visit_fee_entries_staff ON public.visit_fee_entries;
CREATE POLICY p_visit_fee_entries_staff ON public.visit_fee_entries FOR SELECT TO authenticated USING (public.has_permission('visit_fees.manage'));

-- ---------------------------------------------------------------------------
-- What is owed. Unconfirmed fees count (the customer sees them and can
-- dispute); disputed, waived and refunded ones do not. A cancelled job owes
-- the visit charge only if arrival was confirmed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_computed_payable(p_booking_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH b AS (SELECT pricing_type, base_amount, status FROM public.bookings WHERE id = p_booking_id),
       e AS (SELECT coalesce(sum(total_amount), 0) AS approved, count(*) AS n
             FROM public.booking_estimates WHERE booking_id = p_booking_id AND status = 'approved'),
       v AS (SELECT coalesce(sum(f.amount_paise), 0) / 100.0 AS fee FROM public.visit_fees f, b
             WHERE f.booking_id = p_booking_id AND (f.status = 'confirmed' OR (f.status = 'claimed' AND b.status <> 'cancelled')))
  SELECT round(v.fee + CASE
    WHEN b.status = 'cancelled' THEN 0
    WHEN b.pricing_type = 'free' THEN e.approved
    WHEN b.pricing_type IN ('fixed', 'inspection') THEN b.base_amount + e.approved
    WHEN e.n > 0 THEN e.approved
    ELSE b.base_amount
  END, 2) FROM b, e, v;
$$;

-- Bring the ledger to what the fee's status says it should be. Posts nothing
-- when it already matches, so repeats are harmless.
CREATE OR REPLACE FUNCTION public.tt_visit_fee_post(p_fee_id uuid, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.visit_fees%ROWTYPE; v_plat integer; v_pro integer;
BEGIN
  SELECT * INTO f FROM public.visit_fees WHERE id = p_fee_id FOR UPDATE;
  SELECT coalesce(sum(platform_paise), 0), coalesce(sum(pro_paise), 0) INTO v_plat, v_pro FROM public.visit_fee_entries WHERE visit_fee_id = f.id;
  v_plat := (CASE WHEN f.status = 'confirmed' THEN f.platform_paise ELSE 0 END) - v_plat;
  v_pro := (CASE WHEN f.status = 'confirmed' THEN f.pro_paise ELSE 0 END) - v_pro;
  IF v_plat = 0 AND v_pro = 0 THEN RETURN; END IF;
  INSERT INTO public.visit_fee_entries(visit_fee_id, kind, platform_paise, pro_paise, note, actor_id)
  VALUES (f.id, CASE WHEN v_plat + v_pro > 0 THEN 'accrual' ELSE 'reversal' END, v_plat, v_pro, p_note, auth.uid());
END $$;

-- Re-work the amount due if a payment row exists, or the job was cancelled
-- after a confirmed arrival.
CREATE OR REPLACE FUNCTION public.tt_visit_fee_sync(p_booking_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.payments WHERE booking_id = p_booking_id)
     OR EXISTS (SELECT 1 FROM public.bookings b JOIN public.visit_fees f ON f.booking_id = b.id AND f.status = 'confirmed'
                WHERE b.id = p_booking_id AND b.status IN ('cancelled', 'work_completed', 'closed')) THEN
    PERFORM public.tt_sync_payment(p_booking_id);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.tt_visit_fee_confirm(p_booking_id uuid, p_method text, p_by uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  UPDATE public.visit_fees SET status = 'confirmed', confirmed_at = now(), confirmed_by = p_by, confirm_method = p_method
  WHERE booking_id = p_booking_id AND status = 'claimed' RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN false; END IF;
  PERFORM public.tt_visit_fee_post(v_id, 'Arrival confirmed (' || p_method || ')');
  PERFORM public.tt_visit_fee_sync(p_booking_id);
  PERFORM public.tt_audit('visit_fee.confirmed', 'visit_fees', v_id, jsonb_build_object('booking_id', p_booking_id, 'method', p_method));
  RETURN true;
END $$;

-- Raised by the status change itself, whichever function caused it. Leaving
-- "assigned"/"on the way" by cancelling never gets here, so a job cancelled
-- before arrival is never charged.
CREATE OR REPLACE FUNCTION public.tt_visit_fee_on_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.visit_fee_config%ROWTYPE; v_paise integer := round(NEW.visit_fee * 100); v_plat integer; v_id uuid;
BEGIN
  IF NEW.status = 'arrived' AND OLD.status IN ('assigned', 'on_the_way') AND v_paise > 0 AND NEW.pro_id IS NOT NULL THEN
    SELECT * INTO c FROM public.visit_fee_config WHERE id;
    -- The price was fixed when the customer booked. If the configured amount
    -- has changed since, keep the same proportions; the parts still add up.
    v_plat := CASE WHEN c.amount_paise = v_paise THEN c.platform_paise
                   WHEN c.amount_paise > 0 THEN round(v_paise::numeric * c.platform_paise / c.amount_paise)
                   ELSE v_paise END;
    INSERT INTO public.visit_fees(booking_id, pro_id, amount_paise, platform_paise, pro_paise, arrival_marked_by)
    VALUES (NEW.id, NEW.pro_id, v_paise, v_plat, v_paise - v_plat, auth.uid())
    ON CONFLICT (booking_id) WHERE status NOT IN ('waived', 'refunded') DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN
      PERFORM public.tt_audit('visit_fee.claimed', 'visit_fees', v_id, jsonb_build_object('booking_id', NEW.id, 'pro_id', NEW.pro_id));
    END IF;
  ELSIF auth.uid() = NEW.customer_id AND (NEW.status = 'closed' OR (OLD.status = 'awaiting_approval' AND NEW.status = 'in_progress')) THEN
    -- The customer answered the Pro's estimate or closed the finished job.
    PERFORM public.tt_visit_fee_confirm(NEW.id, 'implied', auth.uid());
  END IF;
  IF NEW.status = 'cancelled' THEN PERFORM public.tt_visit_fee_sync(NEW.id); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_booking_visit_fee ON public.bookings;
CREATE TRIGGER trg_booking_visit_fee AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.tt_visit_fee_on_status();

-- ---------------------------------------------------------------------------
-- Arrival
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_arrival_code(p_booking_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_code text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.bookings WHERE id = p_booking_id AND customer_id = auth.uid()
      AND visit_fee > 0 AND status IN ('assigned', 'on_the_way', 'arrived')) THEN RETURN NULL; END IF;
  INSERT INTO public.booking_arrival_codes(booking_id, code)
  VALUES (p_booking_id, lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 10000)::text, 4, '0'))
  ON CONFLICT (booking_id) DO NOTHING;
  SELECT code INTO v_code FROM public.booking_arrival_codes WHERE booking_id = p_booking_id;
  RETURN v_code;
END $$;

-- Returns {ok, message}; a wrong code must not raise, or the failed attempt
-- would be rolled back and never counted.
CREATE OR REPLACE FUNCTION public.confirm_arrival_code(p_booking_id uuid, p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; c public.booking_arrival_codes%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_booking_pro(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status NOT IN ('arrived', 'in_progress', 'awaiting_approval', 'work_completed') THEN
    RAISE EXCEPTION 'Mark your arrival first.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.visit_fees WHERE booking_id = b.id AND status = 'claimed') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'This visit does not need a code.');
  END IF;
  SELECT * INTO c FROM public.booking_arrival_codes WHERE booking_id = b.id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'message', 'Ask the customer to open this job in their app; the code is shown there.'); END IF;
  IF c.attempts >= 5 THEN RETURN jsonb_build_object('ok', false, 'message', 'Too many wrong codes. Ask the customer to confirm in their app.'); END IF;
  IF c.code IS DISTINCT FROM trim(p_code) THEN
    UPDATE public.booking_arrival_codes SET attempts = attempts + 1 WHERE booking_id = b.id;
    RETURN jsonb_build_object('ok', false, 'message', 'That code is not right.');
  END IF;
  PERFORM public.tt_visit_fee_confirm(b.id, 'code', auth.uid());
  RETURN jsonb_build_object('ok', true, 'message', 'Arrival confirmed.');
END $$;

-- The Pro marks arrival, with the phone's position as evidence where available.
CREATE OR REPLACE FUNCTION public.mark_arrived(p_booking_id uuid, p_lat numeric DEFAULT NULL, p_lng numeric DEFAULT NULL, p_accuracy integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; v_m integer; v_check text := 'none'; v_acc integer := least(greatest(coalesce(p_accuracy, 1000), 0), 100000);
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_booking_pro(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status NOT IN ('assigned', 'on_the_way') THEN RAISE EXCEPTION 'Arrival is already marked for this job.' USING ERRCODE = 'P0001'; END IF;
  IF (p_lat IS NULL) <> (p_lng IS NULL) OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Location is not valid.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public.transition_booking(b.id, 'arrived');
  IF p_lat IS NOT NULL THEN
    v_m := round(public.tt_distance_km(b.lat, b.lng, p_lat, p_lng) * 1000);
    -- A vague fix proves nothing, so it never counts as a match.
    v_check := CASE WHEN v_m IS NULL THEN 'no_pin' WHEN v_m <= 300 AND v_acc <= 200 THEN 'match' WHEN v_m > 300 + v_acc THEN 'far' ELSE 'none' END;
    UPDATE public.visit_fees SET arrival_lat = round(p_lat, 6), arrival_lng = round(p_lng, 6), arrival_accuracy_m = v_acc,
      distance_m = v_m, location_check = v_check
    WHERE booking_id = b.id AND status = 'claimed';
  END IF;
  RETURN jsonb_build_object('location_check', v_check);
END $$;

CREATE OR REPLACE FUNCTION public.confirm_visit(p_booking_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM 1 FROM public.bookings WHERE id = p_booking_id AND customer_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF NOT public.tt_visit_fee_confirm(p_booking_id, 'customer', auth.uid()) THEN
    RAISE EXCEPTION 'There is no arrival waiting to be confirmed.' USING ERRCODE = 'P0001';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.dispute_visit(p_booking_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; f public.visit_fees%ROWTYPE; u uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id AND customer_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(p_reason, ''))) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'Tell us what happened (5 to 500 characters).' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO f FROM public.visit_fees WHERE booking_id = b.id AND status NOT IN ('waived', 'refunded') FOR UPDATE;
  -- A fee the customer already confirmed, or that staff settled, is final here.
  IF NOT FOUND OR NOT (f.status = 'claimed' OR (f.status = 'confirmed' AND f.confirm_method = 'location' AND f.arrived_at > now() - interval '7 days')) THEN
    RAISE EXCEPTION 'This visit charge can no longer be disputed here. Please raise a complaint instead.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.visit_fees SET status = 'disputed', disputed_at = now(), dispute_reason = trim(p_reason) WHERE id = f.id;
  PERFORM public.tt_visit_fee_post(f.id, 'Disputed by customer');
  PERFORM public.tt_visit_fee_sync(b.id);
  FOR u IN SELECT public.tt_users_with_permission('visit_fees.manage') LOOP
    PERFORM public.tt_notify(u, 'visit_fee.disputed', b.reference || ': arrival disputed', trim(p_reason), '/admin/visit-charges', 'bookings', b.id,
      'visit_fee.disputed:' || f.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  END LOOP;
  PERFORM public.tt_notify_booking(b.id, 'visit_fee.disputed', b.reference || ': customer disputes your arrival',
    'Our team will review it. The visit charge is on hold until then.', false, false, true);
  PERFORM public.tt_audit('visit_fee.disputed', 'visit_fees', f.id, jsonb_build_object('booking_id', b.id, 'reason', trim(p_reason)));
END $$;

-- Staff decision: confirm | waive | refund. "refund" records money already
-- handed back for a cash/UPI payment; online payments go through the gateway
-- refund, which sets the fee to refunded itself. p_reopen sends a job with a
-- false arrival back to other Pros.
CREATE OR REPLACE FUNCTION public.resolve_visit_fee(p_fee_id uuid, p_action text, p_note text, p_reopen boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f public.visit_fees%ROWTYPE; b public.bookings%ROWTYPE; p public.payments%ROWTYPE; v_note text := trim(coalesce(p_note, '')); v_due numeric; v_from public.booking_status; v_pro uuid;
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(v_note) < 3 THEN RAISE EXCEPTION 'Give a reason. The customer and the Pro will see it.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = (SELECT booking_id FROM public.visit_fees WHERE id = p_fee_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Visit charge not found.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO f FROM public.visit_fees WHERE id = p_fee_id FOR UPDATE;
  IF p_action = 'confirm' AND f.status IN ('claimed', 'disputed') THEN
    UPDATE public.visit_fees SET status = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid(), confirm_method = 'staff',
      resolved_at = now(), resolved_by = auth.uid(), resolution_note = v_note WHERE id = f.id;
  ELSIF p_action IN ('waive', 'refund') AND f.status IN ('claimed', 'confirmed', 'disputed') THEN
    SELECT * INTO p FROM public.payments WHERE booking_id = b.id FOR UPDATE;
    UPDATE public.visit_fees SET status = CASE WHEN p_action = 'waive' THEN 'waived' ELSE 'refunded' END::public.visit_fee_status,
      resolved_at = now(), resolved_by = auth.uid(), resolution_note = v_note WHERE id = f.id;
    v_due := public.tt_computed_payable(b.id);
    IF p_action = 'waive' AND p.id IS NOT NULL AND NOT p.payable_overridden AND p.amount_paid > v_due THEN
      RAISE EXCEPTION 'The customer has already paid this charge. Refund it instead.' USING ERRCODE = 'P0001';
    END IF;
    IF p_action = 'refund' THEN PERFORM public.record_refund(b.id, f.amount_paise / 100.0, 'Visit charge: ' || v_note, NULL); END IF;
  ELSE
    RAISE EXCEPTION 'That is not possible while the visit charge is %.', f.status USING ERRCODE = 'P0001';
  END IF;
  PERFORM public.tt_visit_fee_post(f.id, 'Staff: ' || p_action || ' - ' || v_note);
  PERFORM public.tt_visit_fee_sync(b.id);
  PERFORM public.tt_notify_booking(b.id, 'visit_fee.resolved', b.reference || ': visit charge ' ||
    CASE p_action WHEN 'confirm' THEN 'confirmed' WHEN 'waive' THEN 'removed' ELSE 'refunded' END, v_note, true, false, true);
  PERFORM public.tt_audit('visit_fee.' || p_action, 'visit_fees', f.id, jsonb_build_object('booking_id', b.id, 'from', f.status, 'note', v_note, 'reopen', p_reopen));
  IF p_reopen THEN
    IF p_action <> 'waive' OR b.status <> 'arrived' THEN
      RAISE EXCEPTION 'Only a job still marked "arrived" can go back to other Pros, and only with the charge removed.' USING ERRCODE = 'P0001';
    END IF;
    v_from := b.status; v_pro := b.pro_id;
    INSERT INTO public.booking_pro_exclusions(booking_id, pro_id, reason) VALUES (b.id, v_pro, 'false arrival') ON CONFLICT DO NOTHING;
    UPDATE public.bookings SET status = 'open', pro_id = NULL, claimed_at = NULL, assigned_by = NULL, unclaimed_alerted_at = NULL
    WHERE id = b.id RETURNING * INTO b;
    DELETE FROM public.booking_arrival_codes WHERE booking_id = b.id;
    PERFORM public.tt_booking_history(b, v_from, 'released', 'We are finding you another Pro.');
    PERFORM public.tt_notify_pool(b.id);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------
-- Customers get the total and status only. The Pro on the job also gets their
-- own earning. Nobody but fee staff sees the split.
CREATE OR REPLACE FUNCTION public.booking_visit_fee(p_booking_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
      'amount', coalesce(round(f.amount_paise / 100.0, 2), b.visit_fee),
      'status', coalesce(f.status::text, 'not_due'), 'arrived_at', f.arrived_at, 'confirmed_at', f.confirmed_at,
      'dispute_reason', f.dispute_reason, 'resolution_note', f.resolution_note,
      'can_confirm', coalesce(b.customer_id = auth.uid() AND f.status = 'claimed', false),
      'can_dispute', coalesce(b.customer_id = auth.uid() AND (f.status = 'claimed'
        OR (f.status = 'confirmed' AND f.confirm_method = 'location' AND f.arrived_at > now() - interval '7 days')), false),
      'can_enter_code', coalesce(f.status = 'claimed' AND b.customer_id <> auth.uid() AND public.is_booking_pro(b.id), false))
    || CASE WHEN f.id IS NOT NULL AND b.customer_id <> auth.uid() AND public.is_booking_pro(b.id)
         THEN jsonb_build_object('my_earning', round(f.pro_paise / 100.0, 2)) ELSE '{}'::jsonb END
  FROM public.bookings b
  LEFT JOIN LATERAL (SELECT * FROM public.visit_fees x WHERE x.booking_id = b.id ORDER BY x.created_at DESC LIMIT 1) f ON true
  WHERE b.id = p_booking_id AND b.visit_fee > 0 AND public.can_view_booking(b.id);
$$;

CREATE OR REPLACE FUNCTION public.my_visit_earnings(p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH mine AS (SELECT f.*, b.reference FROM public.visit_fees f JOIN public.pros p ON p.id = f.pro_id AND p.user_id = auth.uid()
                JOIN public.bookings b ON b.id = f.booking_id)
  SELECT jsonb_build_object(
    'confirmed', (SELECT coalesce(sum(pro_paise), 0) / 100.0 FROM mine WHERE status = 'confirmed'),
    'on_hold', (SELECT coalesce(sum(pro_paise), 0) / 100.0 FROM mine WHERE status IN ('claimed', 'disputed')),
    'visits', (SELECT count(*) FROM mine WHERE status = 'confirmed'),
    'rows', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM (
      SELECT booking_id, reference, status, round(pro_paise / 100.0, 2) AS amount, arrived_at FROM mine
      ORDER BY arrived_at DESC LIMIT greatest(1, least(p_limit, 200))) x));
$$;

-- ---------------------------------------------------------------------------
-- Every five minutes, with the job sweeper
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_sweep_visit_fees()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; u uuid; n integer := 0;
BEGIN
  FOR r IN SELECT f.id, f.booking_id, f.location_check, b.reference FROM public.visit_fees f JOIN public.bookings b ON b.id = f.booking_id
           WHERE f.status = 'claimed' AND f.arrived_at < now() - interval '24 hours' AND f.review_alerted_at IS NULL
           ORDER BY f.arrived_at LIMIT 200 FOR UPDATE OF b SKIP LOCKED LOOP
    IF r.location_check = 'match' THEN
      IF public.tt_visit_fee_confirm(r.booking_id, 'location', NULL) THEN n := n + 1; END IF;
    ELSE
      UPDATE public.visit_fees SET review_alerted_at = now() WHERE id = r.id;
      FOR u IN SELECT public.tt_users_with_permission('visit_fees.manage') LOOP
        PERFORM public.tt_notify(u, 'visit_fee.review', r.reference || ': arrival not confirmed',
          'The customer has not confirmed this visit and the location could not prove it.', '/admin/visit-charges', 'bookings', r.booking_id, 'visit_fee.review:' || r.id);
      END LOOP;
    END IF;
  END LOOP;
  RETURN n;
END $$;
CREATE OR REPLACE FUNCTION public.tt_sweep_jobs()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.app_settings := public.tt_settings(); b public.bookings%ROWTYPE; u uuid; v_flagged integer := 0; v_opened integer := 0;
BEGIN
  FOR b IN SELECT * FROM public.bookings WHERE status = 'open' AND offered_pro_id IS NOT NULL AND offer_expires_at <= now() FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.bookings SET offered_pro_id = NULL, offer_expires_at = NULL WHERE id = b.id;
    PERFORM public.tt_notify_pool(b.id);
    v_opened := v_opened + 1;
  END LOOP;
  FOR b IN SELECT * FROM public.bookings WHERE status = 'open' AND unclaimed_alerted_at IS NULL
           AND created_at < now() - make_interval(mins => s.unclaimed_alert_minutes)
           AND (offered_pro_id IS NULL OR offer_expires_at <= now())
           FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.bookings SET unclaimed_alerted_at = now() WHERE id = b.id;
    FOR u IN SELECT public.tt_users_with_permission('bookings.assign') LOOP
      PERFORM public.tt_notify(u, 'job.unclaimed', 'Unclaimed for ' || s.unclaimed_alert_minutes || ' min · ' || b.reference,
        (b.address->>'area') || ' · ' || public.tt_fmt_when(b.preferred_start) || '. Assign a Pro by hand.',
        '/admin/jobs/' || b.id, 'bookings', b.id, 'job.unclaimed:' || b.id);
    END LOOP;
    v_flagged := v_flagged + 1;
  END LOOP;
  PERFORM public.tt_sweep_visit_fees();
  RETURN jsonb_build_object('unclaimed_flagged', v_flagged, 'offers_opened', v_opened);
END $$;

-- A cancelled job can still take the money for a confirmed visit.
CREATE OR REPLACE FUNCTION public.record_payment(
  p_booking_id uuid, p_amount numeric, p_method public.payment_method, p_reference text DEFAULT NULL,
  p_paid_at timestamptz DEFAULT NULL, p_notes text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE; p public.payments%ROWTYPE; v_tx uuid; v_rc uuid; v_no text;
  v_ref text := nullif(trim(coalesce(p_reference, '')), '');
  v_staff boolean := public.has_permission('payments.record');
  v_pro boolean;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_pro := public.is_booking_pro(b.id);
  IF NOT (v_staff OR v_pro) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_method = 'gateway' THEN
    RAISE EXCEPTION 'Online payments are recorded automatically once the payment gateway confirms them. Record the method the customer actually used.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_staff AND p_method NOT IN ('cash', 'upi') THEN RAISE EXCEPTION 'Pros can record cash or UPI payments.' USING ERRCODE = 'P0001'; END IF;
  IF NOT v_staff AND b.status NOT IN ('work_completed', 'closed', 'cancelled') THEN
    RAISE EXCEPTION 'Record the payment after you mark the work complete.' USING ERRCODE = 'P0001';
  END IF;
  IF b.status = 'cancelled' AND public.tt_computed_payable(b.id) <= 0 THEN RAISE EXCEPTION 'This job is cancelled.' USING ERRCODE = 'P0001'; END IF;
  IF p_method IN ('upi', 'bank_transfer', 'card') AND v_ref IS NULL THEN
    RAISE EXCEPTION 'Enter the transaction reference (UPI ref / UTR / card slip number).' USING ERRCODE = 'P0001';
  END IF;
  IF p_paid_at IS NOT NULL AND (p_paid_at > now() + interval '5 minutes' OR p_paid_at < now() - interval '1 year') THEN
    RAISE EXCEPTION 'Payment date must be within the last year and not in the future.' USING ERRCODE = 'P0001';
  END IF;
  p := public.tt_sync_payment(b.id);
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Enter the amount received.' USING ERRCODE = 'P0001'; END IF;
  IF round(p_amount, 2) > p.amount_payable - p.amount_paid THEN
    RAISE EXCEPTION 'Amount is more than the balance due (₹%).', p.amount_payable - p.amount_paid USING ERRCODE = 'P0001';
  END IF;
  IF v_ref IS NOT NULL AND EXISTS (SELECT 1 FROM public.payment_transactions WHERE method = p_method AND reference = v_ref AND status = 'succeeded') THEN
    RAISE EXCEPTION 'A payment with this reference is already recorded.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.payment_transactions(payment_id, amount, method, status, reference, paid_at, notes, recorded_by, recorded_by_pro)
  VALUES (p.id, round(p_amount, 2), p_method, 'succeeded', v_ref, coalesce(p_paid_at, now()), nullif(trim(coalesce(p_notes, '')), ''),
    auth.uid(), v_pro AND NOT v_staff)
  RETURNING id INTO v_tx;
  p.amount_paid := p.amount_paid + round(p_amount, 2);
  p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_paid = p.amount_paid, status = p.status WHERE id = p.id;
  v_no := public.tt_next_reference('receipt', 'RCT');
  INSERT INTO public.payment_receipts(payment_id, transaction_id, receipt_number) VALUES (p.id, v_tx, v_no) RETURNING id INTO v_rc;
  PERFORM public.tt_notify_booking(b.id, 'payment.recorded', b.reference || ': payment received',
    'Received ₹' || to_char(round(p_amount, 2), 'FM9999999990.00') || ' by ' || replace(p_method::text, '_', ' ') || '. Receipt ' || v_no || '.',
    true, false, NOT v_pro);
  PERFORM public.tt_audit('payment.recorded', 'payment_transactions', v_tx,
    jsonb_build_object('booking_id', b.id, 'amount', round(p_amount, 2), 'method', p_method, 'reference', v_ref, 'receipt', v_no, 'by_pro', v_pro AND NOT v_staff));
  RETURN jsonb_build_object('receipt_id', v_rc, 'receipt_number', v_no, 'status', p.status);
END $$;

-- Confirmed totals for staff. Reversals are stored negative, so the ledger just adds up.
CREATE OR REPLACE FUNCTION public.visit_fee_totals()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT jsonb_build_object('platform', coalesce(sum(platform_paise), 0) / 100.0,
    'pros', coalesce(sum(pro_paise), 0) / 100.0) FROM public.visit_fee_entries);
END $$;
REVOKE ALL ON FUNCTION public.visit_fee_totals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visit_fee_totals() TO authenticated;

REVOKE ALL ON FUNCTION public.tt_visit_fee_post(uuid, text), public.tt_visit_fee_sync(uuid), public.tt_visit_fee_confirm(uuid, text, uuid),
  public.tt_visit_fee_on_status(), public.tt_sweep_visit_fees() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.my_arrival_code(uuid), public.confirm_arrival_code(uuid, text), public.mark_arrived(uuid, numeric, numeric, integer),
  public.confirm_visit(uuid), public.dispute_visit(uuid, text), public.resolve_visit_fee(uuid, text, text, boolean),
  public.booking_visit_fee(uuid), public.my_visit_earnings(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_arrival_code(uuid), public.confirm_arrival_code(uuid, text), public.mark_arrived(uuid, numeric, numeric, integer),
  public.confirm_visit(uuid), public.dispute_visit(uuid, text), public.resolve_visit_fee(uuid, text, text, boolean),
  public.booking_visit_fee(uuid), public.my_visit_earnings(integer) TO authenticated;

COMMIT;
