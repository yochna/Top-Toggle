-- Pros can pay the platform share ahead: one payment covers the next ten visits.
-- Extra money already carried over to later visits; this adds a way to pay it in,
-- see what is left, and give back what a Pro didn't use. Safe to run twice.
BEGIN;

ALTER TABLE public.pro_due_payments ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'payment';
ALTER TABLE public.pro_due_payments DROP CONSTRAINT IF EXISTS pro_due_payments_kind_check;
ALTER TABLE public.pro_due_payments ADD CONSTRAINT pro_due_payments_kind_check CHECK (kind = 'payment' OR (kind = 'refund' AND status = 'received'));

-- Ten visits at today's share, in paise.
CREATE OR REPLACE FUNCTION public.tt_due_advance()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT platform_paise * 10 FROM public.visit_fee_config LIMIT 1), 0);
$$;

-- As before, with refunds taken off what was received.
CREATE OR REPLACE FUNCTION public.tt_pro_due(p_pro_id uuid, OUT share integer, OUT received integer, OUT submitted integer, OUT distrust boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    (SELECT coalesce(sum(f.platform_paise), 0)::integer FROM public.visit_fees f
     WHERE f.pro_id = p_pro_id AND f.status = 'confirmed' AND f.confirmed_at >= (SELECT dues_from FROM public.app_settings WHERE id)
       AND (SELECT t.recorded_by_pro FROM public.payment_transactions t JOIN public.payments m ON m.id = t.payment_id
            WHERE m.booking_id = f.booking_id AND t.status = 'succeeded' ORDER BY t.created_at, t.id LIMIT 1)),
    (SELECT coalesce(sum(CASE kind WHEN 'refund' THEN -amount_paise ELSE amount_paise END), 0)::integer
     FROM public.pro_due_payments WHERE pro_id = p_pro_id AND status = 'received'),
    (SELECT coalesce(sum(amount_paise), 0)::integer FROM public.pro_due_payments WHERE pro_id = p_pro_id AND status = 'submitted'),
    EXISTS (SELECT 1 FROM public.pro_due_payments WHERE pro_id = p_pro_id AND status = 'rejected');
$$;

-- balance: confirmed money not used yet; covers: visits it pays for. advance: what paying ahead costs.
CREATE OR REPLACE FUNCTION public.my_platform_dues()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'to_pay', CASE WHEN s.business_upi_id IS NULL THEN 0 ELSE greatest(d.share - d.received - d.submitted, 0) / 100.0 END,
    'checking', d.submitted / 100.0, 'blocked', public.tt_pro_blocked(p.id), 'rejected', d.distrust,
    'balance', greatest(d.received - d.share, 0) / 100.0,
    'covers', coalesce(greatest(d.received - d.share, 0) * 10 / nullif(public.tt_due_advance(), 0), 0),
    'advance', CASE WHEN s.business_upi_id IS NULL OR d.received + d.submitted - d.share >= public.tt_due_advance()
      OR d.share - d.received - d.submitted >= public.tt_due_advance() THEN 0 ELSE public.tt_due_advance() / 100.0 END,
    'upi_id', s.business_upi_id, 'name', s.business_name,
    'payments', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM (
      SELECT id, amount_paise / 100.0 AS amount, method, reference, status, kind, note, created_at FROM public.pro_due_payments
      WHERE pro_id = p.id ORDER BY created_at DESC LIMIT 20) x))
  FROM public.pros p CROSS JOIN public.app_settings s CROSS JOIN LATERAL public.tt_pro_due(p.id) d
  WHERE p.user_id = auth.uid() AND s.id;
$$;

-- Both ways of paying. The amount is always worked out here, never sent in.
CREATE OR REPLACE FUNCTION public.tt_submit_due(p_reference text, p_ahead boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p public.pros%ROWTYPE; d record; v_ref text := regexp_replace(coalesce(p_reference, ''), '[[:space:]]', '', 'g');
  v_owed integer; v_amt integer; v_adv integer := public.tt_due_advance(); v_id uuid; u uuid;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid() FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF v_ref !~ '^[0-9]{12}$' THEN RAISE EXCEPTION 'Enter the 12-digit UPI transaction number.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO d FROM public.tt_pro_due(p.id);
  v_owed := d.share - d.received - d.submitted;
  IF p_ahead THEN
    IF v_adv <= 0 OR (SELECT business_upi_id FROM public.app_settings WHERE id) IS NULL THEN
      RAISE EXCEPTION 'Paying ahead is not available right now.' USING ERRCODE = 'P0001';
    END IF;
    IF v_owed >= v_adv THEN RAISE EXCEPTION 'Pay what you owe first.' USING ERRCODE = 'P0001'; END IF;
    IF -v_owed >= v_adv THEN RAISE EXCEPTION 'You have already paid ahead.' USING ERRCODE = 'P0001'; END IF;
    v_amt := v_adv;
  ELSE
    IF v_owed <= 0 THEN RAISE EXCEPTION 'You have nothing to pay right now.' USING ERRCODE = 'P0001'; END IF;
    v_amt := v_owed;
  END IF;
  -- The same number can't settle a customer's payment and this.
  IF EXISTS (SELECT 1 FROM public.payment_transactions WHERE reference = v_ref) THEN
    RAISE EXCEPTION 'This transaction number has already been used.' USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    INSERT INTO public.pro_due_payments(pro_id, amount_paise, method, reference, created_by) VALUES (p.id, v_amt, 'upi', v_ref, auth.uid()) RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'This transaction number has already been used.' USING ERRCODE = 'P0001';
  END;
  FOR u IN SELECT public.tt_users_with_permission('visit_fees.manage') LOOP
    PERFORM public.tt_notify(u, 'dues.submitted', p.full_name || ' paid ₹' || to_char(v_amt / 100.0, 'FM999999990.00') || CASE WHEN p_ahead THEN ' ahead' ELSE '' END,
      'UPI ' || v_ref || '. Check that it reached your account.', '/admin/dues', 'pro_due_payments', v_id, 'dues.submitted:' || v_id);
  END LOOP;
  PERFORM public.tt_audit('dues.submitted', 'pro_due_payments', v_id, jsonb_build_object('pro_id', p.id, 'amount_paise', v_amt, 'reference', v_ref, 'ahead', p_ahead));
  RETURN jsonb_build_object('unlocked', NOT public.tt_pro_blocked(p.id));
END $$;

CREATE OR REPLACE FUNCTION public.pay_platform_due(p_reference text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.tt_submit_due(p_reference, false); $$;
CREATE OR REPLACE FUNCTION public.pay_platform_ahead(p_reference text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.tt_submit_due(p_reference, true); $$;

-- As before; a refund isn't something to confirm.
CREATE OR REPLACE FUNCTION public.review_due_payment(p_id uuid, p_received boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.pro_due_payments%ROWTYPE; v_to text := CASE WHEN p_received THEN 'received' ELSE 'rejected' END; v_user uuid;
BEGIN
  IF p_received IS NULL OR NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT user_id INTO v_user FROM public.pros WHERE id = (SELECT pro_id FROM public.pro_due_payments WHERE id = p_id) FOR NO KEY UPDATE;
  SELECT * INTO d FROM public.pro_due_payments WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR d.kind <> 'payment' THEN RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0001'; END IF;
  IF d.status = v_to THEN RETURN; END IF;
  UPDATE public.pro_due_payments SET status = v_to, decided_by = auth.uid(), decided_at = now() WHERE id = d.id;
  PERFORM public.tt_notify(v_user, 'dues.' || v_to,
    CASE WHEN p_received THEN 'Payment received: ₹' ELSE 'Payment not received: ₹' END || to_char(d.amount_paise / 100.0, 'FM999999990.00'),
    CASE WHEN p_received THEN 'Thank you. Your account is up to date with this payment.'
         ELSE 'We could not find UPI ' || coalesce(d.reference, '') || ' in our account. Pay again, or contact support if money left your account.' END,
    '/pro/earnings', 'pro_due_payments', d.id, 'dues.' || v_to || ':' || d.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  PERFORM public.tt_audit('dues.' || v_to, 'pro_due_payments', d.id, jsonb_build_object('pro_id', d.pro_id, 'amount_paise', d.amount_paise, 'from', d.status));
END $$;

-- Cash handed to the office: what is owed, plus up to one advance.
CREATE OR REPLACE FUNCTION public.record_due_cash(p_pro_id uuid, p_amount numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d record; v_paise integer := round(p_amount * 100); v_id uuid; v_user uuid;
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT user_id INTO v_user FROM public.pros WHERE id = p_pro_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pro not found.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO d FROM public.tt_pro_due(p_pro_id);
  IF v_paise IS NULL OR v_paise <= 0 OR v_paise > d.share - d.received - d.submitted + public.tt_due_advance() THEN
    RAISE EXCEPTION 'Enter an amount up to what this Pro owes plus one advance.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.pro_due_payments(pro_id, amount_paise, method, status, created_by, decided_by, decided_at)
  VALUES (p_pro_id, v_paise, 'cash', 'received', auth.uid(), auth.uid(), now()) RETURNING id INTO v_id;
  PERFORM public.tt_notify(v_user, 'dues.received', 'Payment received: ₹' || to_char(v_paise / 100.0, 'FM999999990.00'), 'Paid in cash to our office.',
    '/pro/earnings', 'pro_due_payments', v_id, 'dues.received:' || v_id);
  PERFORM public.tt_audit('dues.cash', 'pro_due_payments', v_id, jsonb_build_object('pro_id', p_pro_id, 'amount_paise', v_paise));
END $$;

-- Staff sent back everything a Pro paid ahead and didn't use. With a reference it
-- went by UPI, without one in cash.
CREATE OR REPLACE FUNCTION public.refund_due_balance(p_pro_id uuid, p_reference text DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d record; v_ref text := nullif(regexp_replace(coalesce(p_reference, ''), '[[:space:]]', '', 'g'), ''); v_paise integer; v_id uuid; v_user uuid;
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF v_ref IS NOT NULL AND v_ref !~ '^[0-9]{12}$' THEN RAISE EXCEPTION 'Enter the 12-digit UPI transaction number.' USING ERRCODE = 'P0001'; END IF;
  SELECT user_id INTO v_user FROM public.pros WHERE id = p_pro_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pro not found.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO d FROM public.tt_pro_due(p_pro_id);
  v_paise := d.received - d.share;
  IF v_paise <= 0 THEN RAISE EXCEPTION 'This Pro has no unused money to return.' USING ERRCODE = 'P0001'; END IF;
  BEGIN
    INSERT INTO public.pro_due_payments(pro_id, amount_paise, method, reference, status, kind, created_by, decided_by, decided_at)
    VALUES (p_pro_id, v_paise, CASE WHEN v_ref IS NULL THEN 'cash' ELSE 'upi' END, v_ref, 'received', 'refund', auth.uid(), auth.uid(), now()) RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'This transaction number has already been used.' USING ERRCODE = 'P0001';
  END;
  PERFORM public.tt_notify(v_user, 'dues.refunded', 'We returned ₹' || to_char(v_paise / 100.0, 'FM999999990.00'),
    CASE WHEN v_ref IS NULL THEN 'Paid to you in cash.' ELSE 'Sent by UPI ' || v_ref || '.' END, '/pro/earnings', 'pro_due_payments', v_id, 'dues.refunded:' || v_id);
  PERFORM public.tt_audit('dues.refunded', 'pro_due_payments', v_id, jsonb_build_object('pro_id', p_pro_id, 'amount_paise', v_paise, 'reference', v_ref));
  RETURN v_paise / 100.0;
END $$;

CREATE OR REPLACE FUNCTION public.platform_dues(p_pro_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.owed DESC, x.name), '[]'::jsonb) FROM (
    SELECT p.id, p.full_name AS name, p.phone, p.status, greatest(d.share - d.received - d.submitted, 0) / 100.0 AS owed,
      d.received / 100.0 AS received, d.submitted / 100.0 AS checking, greatest(d.received - d.share, 0) / 100.0 AS balance, public.tt_due_advance() / 100.0 AS advance,
      (SELECT max(f.confirmed_at) FROM public.visit_fees f WHERE f.pro_id = p.id AND f.status = 'confirmed') AS last_visit_at
    FROM public.pros p CROSS JOIN LATERAL public.tt_pro_due(p.id) d
    WHERE (p_pro_id IS NULL OR p.id = p_pro_id) AND (d.share > 0 OR d.received > 0 OR d.submitted > 0)) x);
END $$;

REVOKE ALL ON FUNCTION public.tt_due_advance(), public.tt_submit_due(text, boolean), public.tt_pro_due(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pay_platform_due(text), public.pay_platform_ahead(text), public.refund_due_balance(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_platform_due(text), public.pay_platform_ahead(text), public.refund_due_balance(uuid, text) TO authenticated;

COMMIT;
