-- =============================================================================
-- Online payments (Razorpay). The database never trusts the browser:
--  * the amount comes from the job's balance, worked out here;
--  * tt_gateway_* functions run only as service_role, and the server calls them
--    only after checking Razorpay's signature AND the payment's state;
--  * every step is keyed on a Razorpay id, so repeated callbacks and webhooks
--    change nothing the second time.
-- Successful payments land in the existing payment_transactions / receipts.
-- =============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.gateway_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  amount_paise integer NOT NULL CHECK (amount_paise >= 100),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  mode text NOT NULL CHECK (mode IN ('test', 'live')),
  gateway_order_id text UNIQUE,
  status text NOT NULL DEFAULT 'creating' CHECK (status IN ('creating', 'created', 'paid', 'abandoned')),
  last_checked_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  CHECK (status NOT IN ('created', 'paid') OR gateway_order_id IS NOT NULL)
);
-- One open order per job and mode: Razorpay lets an order be paid only once,
-- so two tabs cannot both take the money.
CREATE UNIQUE INDEX IF NOT EXISTS uq_gateway_orders_open ON public.gateway_orders(booking_id, mode) WHERE status IN ('creating', 'created');

CREATE TABLE IF NOT EXISTS public.gateway_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.gateway_orders(id) ON DELETE RESTRICT,
  gateway_payment_id text NOT NULL UNIQUE,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  status text NOT NULL CHECK (status IN ('failed', 'captured')),
  instrument text,
  error text,
  transaction_id uuid UNIQUE REFERENCES public.payment_transactions(id) ON DELETE RESTRICT,
  surplus_paise integer NOT NULL DEFAULT 0,
  source text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'captured' OR transaction_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_gateway_payments_order ON public.gateway_payments(order_id);

CREATE TABLE IF NOT EXISTS public.gateway_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway_payment_id text NOT NULL REFERENCES public.gateway_payments(gateway_payment_id) ON DELETE RESTRICT,
  gateway_refund_id text UNIQUE,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'pending', 'processed', 'failed')),
  visit_fee_id uuid REFERENCES public.visit_fees(id),
  refund_id uuid UNIQUE REFERENCES public.refunds(id),
  error text,
  requested_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'processed' OR refund_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_gateway_refunds_payment ON public.gateway_refunds(gateway_payment_id);

-- Webhook inbox: ids and types only, never the payload (it holds personal data).
CREATE TABLE IF NOT EXISTS public.gateway_events (
  event_id text PRIMARY KEY CHECK (length(event_id) BETWEEN 5 AND 200),
  event_type text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  attempts integer NOT NULL DEFAULT 1,
  error text
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['gateway_orders', 'gateway_payments', 'gateway_refunds', 'gateway_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS p_%s_staff ON public.%I', t, t);
    EXECUTE format('CREATE POLICY p_%s_staff ON public.%I FOR SELECT TO authenticated USING (public.has_permission(''payments.view''))', t, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------
-- p_user_id is the signed-in customer, checked by the server from the session.
CREATE OR REPLACE FUNCTION public.tt_gateway_prepare_order(p_user_id uuid, p_booking_id uuid, p_mode text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; p public.payments%ROWTYPE; o public.gateway_orders%ROWTYPE; v_paise integer; v_new boolean := false;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id AND customer_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status NOT IN ('work_completed', 'closed', 'cancelled') THEN
    RAISE EXCEPTION 'You can pay online once the work is marked complete.' USING ERRCODE = 'P0001';
  END IF;
  p := public.tt_sync_payment(b.id);
  v_paise := round((p.amount_payable - p.amount_paid) * 100);
  IF v_paise <= 0 THEN RAISE EXCEPTION 'Nothing is due for this job.' USING ERRCODE = 'P0001'; END IF;
  IF v_paise < 100 THEN RAISE EXCEPTION 'The balance is too small to pay online.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO o FROM public.gateway_orders WHERE booking_id = b.id AND mode = p_mode AND status IN ('creating', 'created') FOR UPDATE;
  IF FOUND THEN
    IF o.status = 'creating' AND o.created_at > now() - interval '45 seconds' THEN
      RAISE EXCEPTION 'A payment is already being started. Try again in a minute.' USING ERRCODE = 'P0001';
    END IF;
    IF o.status = 'creating' OR o.amount_paise <> v_paise THEN
      UPDATE public.gateway_orders SET status = 'abandoned' WHERE id = o.id;
      o := NULL;
    END IF;
  END IF;
  IF o.id IS NULL THEN
    INSERT INTO public.gateway_orders(booking_id, amount_paise, mode, created_by) VALUES (b.id, v_paise, p_mode, p_user_id) RETURNING * INTO o;
    v_new := true;
  END IF;
  RETURN jsonb_build_object('id', o.id, 'gateway_order_id', o.gateway_order_id, 'amount_paise', o.amount_paise, 'reference', b.reference,
    'is_new', v_new, 'name', b.address->>'contact_name', 'phone', b.address->>'contact_phone');
END $$;

CREATE OR REPLACE FUNCTION public.tt_gateway_attach_order(p_id uuid, p_gateway_order_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- NULL means Razorpay refused the order.
  UPDATE public.gateway_orders SET gateway_order_id = p_gateway_order_id,
    status = CASE WHEN p_gateway_order_id IS NULL THEN 'abandoned' ELSE 'created' END
  WHERE id = p_id AND status = 'creating';
  IF NOT FOUND THEN RAISE EXCEPTION 'This payment attempt has expired. Try again.' USING ERRCODE = 'P0001'; END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Results
-- ---------------------------------------------------------------------------
-- Money Razorpay reports as captured. Always recorded, even when the balance
-- changed meanwhile: a surplus is flagged for staff to refund, never dropped.
CREATE OR REPLACE FUNCTION public.tt_gateway_capture(p_gateway_order_id text, p_gateway_payment_id text, p_amount_paise integer,
  p_currency text, p_instrument text, p_mode text, p_source text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.gateway_orders%ROWTYPE; b public.bookings%ROWTYPE; p public.payments%ROWTYPE; g public.gateway_payments%ROWTYPE;
  v_amt numeric; v_tx uuid; v_rc uuid; v_no text; v_surplus integer; u uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = (SELECT booking_id FROM public.gateway_orders WHERE gateway_order_id = p_gateway_order_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown order' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO o FROM public.gateway_orders WHERE gateway_order_id = p_gateway_order_id FOR UPDATE;
  SELECT * INTO g FROM public.gateway_payments WHERE gateway_payment_id = p_gateway_payment_id;
  IF FOUND AND g.order_id <> o.id THEN RAISE EXCEPTION 'payment belongs to another order' USING ERRCODE = '22023'; END IF;
  IF g.status = 'captured' THEN
    SELECT id INTO v_rc FROM public.payment_receipts WHERE transaction_id = g.transaction_id;
    RETURN jsonb_build_object('booking_id', b.id, 'receipt_id', v_rc, 'repeat', true);
  END IF;
  IF p_mode IS DISTINCT FROM o.mode OR p_currency IS DISTINCT FROM o.currency OR p_amount_paise IS DISTINCT FROM o.amount_paise THEN
    RAISE EXCEPTION 'payment does not match the order' USING ERRCODE = '22023';
  END IF;
  -- Paying online for the visit is the customer saying the visit happened.
  PERFORM public.tt_visit_fee_confirm(b.id, 'payment', b.customer_id);
  v_amt := round(p_amount_paise / 100.0, 2);
  p := public.tt_sync_payment(b.id);
  v_surplus := greatest(0, round((p.amount_paid + v_amt - p.amount_payable) * 100));
  INSERT INTO public.payment_transactions(payment_id, amount, method, status, reference, gateway_signature_verified, recorded_by)
  VALUES (p.id, v_amt, 'gateway', 'succeeded', p_gateway_payment_id, true, NULL) RETURNING id INTO v_tx;
  p.amount_payable := greatest(p.amount_payable, p.amount_paid + v_amt);
  p.amount_paid := p.amount_paid + v_amt;
  p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_payable = p.amount_payable, amount_paid = p.amount_paid, status = p.status WHERE id = p.id;
  v_no := public.tt_next_reference('receipt', 'RCT');
  INSERT INTO public.payment_receipts(payment_id, transaction_id, receipt_number) VALUES (p.id, v_tx, v_no) RETURNING id INTO v_rc;
  INSERT INTO public.gateway_payments(order_id, gateway_payment_id, amount_paise, status, instrument, transaction_id, surplus_paise, source)
  VALUES (o.id, p_gateway_payment_id, p_amount_paise, 'captured', left(p_instrument, 40), v_tx, v_surplus, p_source)
  ON CONFLICT (gateway_payment_id) DO UPDATE SET status = 'captured', error = NULL, instrument = EXCLUDED.instrument,
    transaction_id = EXCLUDED.transaction_id, surplus_paise = EXCLUDED.surplus_paise, source = EXCLUDED.source, updated_at = now();
  UPDATE public.gateway_orders SET status = 'paid', paid_at = coalesce(paid_at, now()) WHERE id = o.id;
  PERFORM public.tt_notify_booking(b.id, 'payment.recorded', b.reference || ': payment received',
    'Received ₹' || to_char(v_amt, 'FM9999999990.00') || ' online. Receipt ' || v_no || '.', true, false, true);
  IF v_surplus > 0 THEN
    FOR u IN SELECT public.tt_users_with_permission('payments.refund') LOOP
      PERFORM public.tt_notify(u, 'payment.surplus', b.reference || ': customer overpaid online',
        '₹' || to_char(v_surplus / 100.0, 'FM9999999990.00') || ' more than was due. Refund the difference.', '/admin/jobs/' || b.id, 'bookings', b.id, 'surplus:' || p_gateway_payment_id);
    END LOOP;
  END IF;
  PERFORM public.tt_audit('payment.gateway_captured', 'payment_transactions', v_tx, jsonb_build_object('booking_id', b.id, 'amount', v_amt,
    'gateway_payment_id', p_gateway_payment_id, 'mode', o.mode, 'source', p_source, 'surplus_paise', v_surplus, 'receipt', v_no));
  RETURN jsonb_build_object('booking_id', b.id, 'receipt_id', v_rc, 'receipt_number', v_no, 'repeat', false);
END $$;

-- A failed attempt. The order stays open so the customer can retry; a late
-- "failed" never overrides a capture.
CREATE OR REPLACE FUNCTION public.tt_gateway_fail(p_gateway_order_id text, p_gateway_payment_id text, p_amount_paise integer, p_instrument text, p_error text, p_source text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.gateway_payments(order_id, gateway_payment_id, amount_paise, status, instrument, error, source)
  SELECT id, p_gateway_payment_id, p_amount_paise, 'failed', left(p_instrument, 40), left(p_error, 300), p_source
  FROM public.gateway_orders WHERE gateway_order_id = p_gateway_order_id
  ON CONFLICT (gateway_payment_id) DO NOTHING;
$$;

-- ---------------------------------------------------------------------------
-- Refunds: staff ask (amount reserved here), the server calls Razorpay with
-- this row's id as the idempotency key, and the books change only when
-- Razorpay says "processed".
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_gateway_refund(p_transaction_id uuid, p_amount numeric, p_reason text, p_visit_fee boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g public.gateway_payments%ROWTYPE; r public.gateway_refunds%ROWTYPE; v_booking uuid; v_fee public.visit_fees%ROWTYPE; v_paise integer := round(p_amount * 100); v_left integer;
BEGIN
  IF NOT public.has_permission('payments.refund') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason for the refund.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO g FROM public.gateway_payments WHERE transaction_id = p_transaction_id AND status = 'captured' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This is not an online payment.' USING ERRCODE = 'P0001'; END IF;
  SELECT booking_id INTO v_booking FROM public.gateway_orders WHERE id = g.order_id;
  IF p_visit_fee THEN
    IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
    SELECT * INTO v_fee FROM public.visit_fees WHERE booking_id = v_booking AND status IN ('confirmed', 'disputed');
    IF NOT FOUND THEN RAISE EXCEPTION 'There is no visit charge to refund on this job.' USING ERRCODE = 'P0001'; END IF;
    IF EXISTS (SELECT 1 FROM public.gateway_refunds WHERE visit_fee_id = v_fee.id AND status <> 'failed') THEN
      RAISE EXCEPTION 'The visit charge is already being refunded.' USING ERRCODE = 'P0001';
    END IF;
    v_paise := v_fee.amount_paise;
  END IF;
  SELECT g.amount_paise - coalesce(sum(amount_paise), 0) INTO v_left FROM public.gateway_refunds
  WHERE gateway_payment_id = g.gateway_payment_id AND status <> 'failed';
  IF v_paise IS NULL OR v_paise < 100 OR v_paise > v_left THEN
    RAISE EXCEPTION 'Refund at least ₹1 and at most ₹%.', trim_scale(round(v_left / 100.0, 2)) USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.gateway_refunds(gateway_payment_id, amount_paise, reason, visit_fee_id, requested_by)
  VALUES (g.gateway_payment_id, v_paise, trim(p_reason), v_fee.id, auth.uid()) RETURNING * INTO r;
  PERFORM public.tt_audit('payment.gateway_refund_requested', 'gateway_refunds', r.id,
    jsonb_build_object('booking_id', v_booking, 'amount', v_paise / 100.0, 'reason', trim(p_reason), 'visit_fee', p_visit_fee));
  RETURN jsonb_build_object('id', r.id, 'gateway_payment_id', r.gateway_payment_id, 'amount_paise', r.amount_paise, 'booking_id', v_booking);
END $$;

-- p_id is our row; NULL when the refund was made in Razorpay's own dashboard.
CREATE OR REPLACE FUNCTION public.tt_gateway_refund_result(p_id uuid, p_gateway_refund_id text, p_gateway_payment_id text, p_amount_paise integer, p_status text, p_error text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g public.gateway_payments%ROWTYPE; r public.gateway_refunds%ROWTYPE; p public.payments%ROWTYPE; v_booking uuid; v_ref uuid; v_amt numeric;
BEGIN
  IF p_status NOT IN ('pending', 'processed', 'failed') THEN RAISE EXCEPTION 'bad status' USING ERRCODE = '22023'; END IF;
  SELECT o.booking_id INTO v_booking FROM public.gateway_payments x JOIN public.gateway_orders o ON o.id = x.order_id
  WHERE x.gateway_payment_id = coalesce(p_gateway_payment_id, (SELECT gateway_payment_id FROM public.gateway_refunds WHERE id = p_id)) AND x.status = 'captured';
  IF v_booking IS NULL THEN RAISE EXCEPTION 'unknown payment' USING ERRCODE = 'P0002'; END IF;
  PERFORM 1 FROM public.bookings WHERE id = v_booking FOR UPDATE;
  SELECT * INTO r FROM public.gateway_refunds WHERE gateway_refund_id = p_gateway_refund_id FOR UPDATE;
  IF NOT FOUND AND p_id IS NOT NULL THEN SELECT * INTO r FROM public.gateway_refunds WHERE id = p_id FOR UPDATE; END IF;
  IF r.id IS NULL THEN
    IF p_gateway_refund_id IS NULL THEN RETURN; END IF;
    INSERT INTO public.gateway_refunds(gateway_payment_id, gateway_refund_id, amount_paise, reason, status)
    VALUES (p_gateway_payment_id, p_gateway_refund_id, p_amount_paise, 'Refunded in the Razorpay dashboard', 'pending') RETURNING * INTO r;
  END IF;
  IF p_gateway_payment_id IS NOT NULL AND (r.gateway_payment_id <> p_gateway_payment_id OR r.amount_paise IS DISTINCT FROM p_amount_paise) THEN
    RAISE EXCEPTION 'refund does not match' USING ERRCODE = '22023';
  END IF;
  IF r.status = 'processed' THEN RETURN; END IF;
  IF p_status <> 'processed' THEN
    UPDATE public.gateway_refunds SET status = p_status, gateway_refund_id = coalesce(gateway_refund_id, p_gateway_refund_id), error = left(p_error, 300), updated_at = now() WHERE id = r.id;
    RETURN;
  END IF;
  SELECT * INTO p FROM public.payments WHERE booking_id = v_booking FOR UPDATE;
  v_amt := round(r.amount_paise / 100.0, 2);
  INSERT INTO public.refunds(payment_id, amount, reason, reference, created_by) VALUES (p.id, v_amt, r.reason, p_gateway_refund_id, r.requested_by) RETURNING id INTO v_ref;
  p.amount_paid := p.amount_paid - v_amt; p.amount_refunded := p.amount_refunded + v_amt;
  p.amount_payable := greatest(p.amount_payable - v_amt, p.amount_paid); p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_paid = p.amount_paid, amount_refunded = p.amount_refunded, amount_payable = p.amount_payable, payable_overridden = true, status = p.status WHERE id = p.id;
  UPDATE public.gateway_refunds SET status = 'processed', gateway_refund_id = coalesce(gateway_refund_id, p_gateway_refund_id), refund_id = v_ref, error = NULL, updated_at = now() WHERE id = r.id;
  IF r.visit_fee_id IS NOT NULL THEN
    UPDATE public.visit_fees SET status = 'refunded', resolved_at = now(), resolved_by = r.requested_by, resolution_note = r.reason WHERE id = r.visit_fee_id AND status <> 'refunded';
    PERFORM public.tt_visit_fee_post(r.visit_fee_id, 'Refunded online: ' || r.reason);
  END IF;
  PERFORM public.tt_notify_booking(v_booking, 'payment.refunded', (SELECT reference FROM public.bookings WHERE id = v_booking) || ': refund processed',
    'Refunded ₹' || to_char(v_amt, 'FM9999999990.00') || ' to your original payment method: ' || r.reason, true, false, false);
  PERFORM public.tt_audit('payment.refunded', 'refunds', v_ref, jsonb_build_object('booking_id', v_booking, 'amount', v_amt, 'reason', r.reason, 'gateway_refund_id', p_gateway_refund_id));
END $$;

-- ---------------------------------------------------------------------------
-- Webhook inbox
-- ---------------------------------------------------------------------------
-- True when this event still has to be handled.
CREATE OR REPLACE FUNCTION public.tt_gateway_event_begin(p_event_id text, p_type text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_done timestamptz;
BEGIN
  INSERT INTO public.gateway_events(event_id, event_type) VALUES (p_event_id, left(p_type, 80))
  ON CONFLICT (event_id) DO UPDATE SET attempts = gateway_events.attempts + 1 RETURNING processed_at INTO v_done;
  RETURN v_done IS NULL;
END $$;
CREATE OR REPLACE FUNCTION public.tt_gateway_event_finish(p_event_id text, p_error text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.gateway_events SET processed_at = CASE WHEN p_error IS NULL THEN now() END, error = left(p_error, 300) WHERE event_id = p_event_id;
$$;
-- Orders to re-check with Razorpay in case a webhook never arrived. Abandoned
-- ones too: the customer may have paid an old checkout window.
CREATE OR REPLACE FUNCTION public.tt_gateway_orders_to_check(p_mode text, p_limit integer DEFAULT 20)
RETURNS TABLE (id uuid, gateway_order_id text) LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.gateway_orders o SET last_checked_at = now() WHERE o.id IN (
    SELECT x.id FROM public.gateway_orders x WHERE x.mode = p_mode AND x.status IN ('created', 'abandoned') AND x.gateway_order_id IS NOT NULL
      AND x.created_at BETWEEN now() - interval '7 days' AND now() - interval '10 minutes'
      AND (x.last_checked_at IS NULL OR x.last_checked_at < now() - interval '30 minutes')
    ORDER BY x.last_checked_at NULLS FIRST LIMIT least(p_limit, 50) FOR UPDATE SKIP LOCKED)
  RETURNING o.id, o.gateway_order_id;
$$;

-- What the customer (and staff) may see about online attempts on a job.
CREATE OR REPLACE FUNCTION public.booking_online_payments(p_booking_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.is_booking_customer(p_booking_id) OR public.has_permission('payments.view') THEN jsonb_build_object(
    'open_order', EXISTS (SELECT 1 FROM public.gateway_orders WHERE booking_id = p_booking_id AND status = 'created'),
    'attempts', (SELECT coalesce(jsonb_agg(jsonb_build_object('status', g.status, 'amount', g.amount_paise / 100.0, 'instrument', g.instrument, 'error', g.error,
        'at', g.updated_at, 'transaction_id', g.transaction_id, 'test', o.mode = 'test') ORDER BY g.created_at DESC), '[]'::jsonb)
      FROM public.gateway_payments g JOIN public.gateway_orders o ON o.id = g.order_id WHERE o.booking_id = p_booking_id),
    'refunds', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'amount', r.amount_paise / 100.0, 'reason', r.reason, 'at', r.updated_at) ORDER BY r.created_at DESC), '[]'::jsonb)
      FROM public.gateway_refunds r JOIN public.gateway_payments g ON g.gateway_payment_id = r.gateway_payment_id
      JOIN public.gateway_orders o ON o.id = g.order_id WHERE o.booking_id = p_booking_id)) END;
$$;

-- ---------------------------------------------------------------------------
-- Manual void/refund must not touch online money.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.void_payment(p_transaction_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.payment_transactions%ROWTYPE; p public.payments%ROWTYPE;
BEGIN
  IF NOT public.has_permission('payments.refund') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO t FROM public.payment_transactions WHERE id = p_transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0001'; END IF;
  IF t.status <> 'succeeded' THEN RAISE EXCEPTION 'This entry is already void.' USING ERRCODE = 'P0001'; END IF;
  IF t.method = 'gateway' THEN RAISE EXCEPTION 'Online payments cannot be voided. Refund it instead.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason for voiding.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM public.payments WHERE id = t.payment_id FOR UPDATE;
  IF p.amount_paid < t.amount THEN RAISE EXCEPTION 'Part of this payment was refunded; it cannot be voided.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.payment_transactions SET status = 'voided', notes = concat_ws(' | ', notes, 'Voided: ' || trim(p_reason)) WHERE id = t.id;
  p.amount_paid := p.amount_paid - t.amount; p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_paid = p.amount_paid, status = p.status WHERE id = p.id;
  PERFORM public.tt_audit('payment.voided', 'payment_transactions', t.id, jsonb_build_object('booking_id', p.booking_id, 'amount', t.amount, 'reason', trim(p_reason)));
END $$;
CREATE OR REPLACE FUNCTION public.record_refund(p_booking_id uuid, p_amount numeric, p_reason text, p_reference text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; p public.payments%ROWTYPE; v_id uuid; v_online numeric;
BEGIN
  IF NOT public.has_permission('payments.refund') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason for the refund.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM public.payments WHERE booking_id = b.id FOR UPDATE;
  IF NOT FOUND OR p.amount_paid <= 0 THEN RAISE EXCEPTION 'Nothing has been collected for this job.' USING ERRCODE = 'P0001'; END IF;
  SELECT coalesce(sum(t.amount), 0) - coalesce((SELECT sum(r.amount_paise) FROM public.gateway_refunds r JOIN public.gateway_payments g ON g.gateway_payment_id = r.gateway_payment_id
      JOIN public.payment_transactions x ON x.id = g.transaction_id WHERE x.payment_id = p.id AND r.status = 'processed'), 0) / 100.0 INTO v_online
  FROM public.payment_transactions t WHERE t.payment_id = p.id AND t.method = 'gateway' AND t.status = 'succeeded';
  IF v_online > 0 AND round(coalesce(p_amount, 0), 2) > p.amount_paid - v_online THEN
    RAISE EXCEPTION 'The customer paid online. Use "Refund online" on that payment.' USING ERRCODE = 'P0001';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR round(p_amount, 2) > p.amount_paid - v_online THEN
    RAISE EXCEPTION 'Refund must be more than 0 and at most ₹%.', p.amount_paid - v_online USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.refunds(payment_id, amount, reason, reference, created_by)
  VALUES (p.id, round(p_amount, 2), trim(p_reason), nullif(trim(coalesce(p_reference, '')), ''), auth.uid()) RETURNING id INTO v_id;
  p.amount_paid := p.amount_paid - round(p_amount, 2);
  p.amount_refunded := p.amount_refunded + round(p_amount, 2);
  p.amount_payable := p.amount_payable - round(p_amount, 2);
  p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_paid = p.amount_paid, amount_refunded = p.amount_refunded, amount_payable = p.amount_payable,
    payable_overridden = true, status = p.status WHERE id = p.id;
  PERFORM public.tt_notify_booking(b.id, 'payment.refunded', b.reference || ': refund processed',
    'Refunded ₹' || to_char(round(p_amount, 2), 'FM9999999990.00') || ': ' || trim(p_reason), true, false, false);
  PERFORM public.tt_audit('payment.refunded', 'refunds', v_id, jsonb_build_object('booking_id', b.id, 'amount', round(p_amount, 2), 'reason', trim(p_reason)));
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.tt_gateway_prepare_order(uuid, uuid, text),
  public.tt_gateway_attach_order(uuid, text),
  public.tt_gateway_capture(text, text, integer, text, text, text, text),
  public.tt_gateway_fail(text, text, integer, text, text, text),
  public.tt_gateway_refund_result(uuid, text, text, integer, text, text),
  public.tt_gateway_event_begin(text, text),
  public.tt_gateway_event_finish(text, text),
  public.tt_gateway_orders_to_check(text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tt_gateway_prepare_order(uuid, uuid, text),
  public.tt_gateway_attach_order(uuid, text),
  public.tt_gateway_capture(text, text, integer, text, text, text, text),
  public.tt_gateway_fail(text, text, integer, text, text, text),
  public.tt_gateway_refund_result(uuid, text, text, integer, text, text),
  public.tt_gateway_event_begin(text, text),
  public.tt_gateway_event_finish(text, text),
  public.tt_gateway_orders_to_check(text, integer)
  TO service_role;
REVOKE ALL ON FUNCTION public.request_gateway_refund(uuid, numeric, text, boolean),
  public.booking_online_payments(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_gateway_refund(uuid, numeric, text, boolean),
  public.booking_online_payments(uuid)
  TO authenticated;

COMMIT;
