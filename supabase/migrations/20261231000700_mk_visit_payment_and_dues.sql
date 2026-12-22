-- =============================================================================
-- Visit charge at the door, and the platform's share owed by Pros.
--
--   1. The customer pays the visit charge to the Pro (cash or UPI) once arrival
--      is confirmed. Work, or an estimate, can't start before that.
--   2. When the Pro took that money, the platform's share of it is a due. It is
--      worked out from the fee ledger and the recorded payments, never typed in.
--   3. A Pro with a due can't take another charged job until they pay it. A UPI
--      reference unlocks them at once; staff check it afterwards. After a
--      reference staff did not receive, theirs count only once checked.
--
-- Dues start the first time the business UPI ID is saved, so nobody is blocked
-- without a way to pay and earlier visits are not billed.
-- =============================================================================
BEGIN;

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS business_upi_id text CHECK (business_upi_id ~ '^[A-Za-z0-9._-]{2,100}@[A-Za-z][A-Za-z0-9]{1,63}$'),
  ADD COLUMN IF NOT EXISTS dues_from timestamptz;
-- Updates are granted column by column; dues_from is only ever set by the trigger.
GRANT UPDATE (business_upi_id) ON public.app_settings TO authenticated;

CREATE OR REPLACE FUNCTION public.tt_dues_start()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.dues_from := coalesce(OLD.dues_from, CASE WHEN NEW.business_upi_id IS NOT NULL THEN now() END);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_dues_start ON public.app_settings;
CREATE TRIGGER trg_dues_start BEFORE UPDATE ON public.app_settings FOR EACH ROW EXECUTE FUNCTION public.tt_dues_start();

CREATE TABLE IF NOT EXISTS public.pro_due_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE RESTRICT,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  method text NOT NULL CHECK (method IN ('upi', 'cash')),
  reference text,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'received', 'rejected')),
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_at timestamptz,
  CHECK (method <> 'upi' OR reference ~ '^[0-9]{12}$'),
  CHECK (status = 'submitted' OR decided_at IS NOT NULL)
);
-- A reference works once, for anyone, even after it was turned down.
CREATE UNIQUE INDEX IF NOT EXISTS uq_pro_due_payments_reference ON public.pro_due_payments(reference) WHERE reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pro_due_payments_pro ON public.pro_due_payments(pro_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pro_due_payments_open ON public.pro_due_payments(created_at) WHERE status = 'submitted';
ALTER TABLE public.pro_due_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pro_due_payments FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pro_due_payments TO service_role;
GRANT SELECT ON public.pro_due_payments TO authenticated;
DROP POLICY IF EXISTS p_pro_due_payments_staff ON public.pro_due_payments;
CREATE POLICY p_pro_due_payments_staff ON public.pro_due_payments FOR SELECT TO authenticated USING (public.has_permission('visit_fees.manage'));

-- ---------------------------------------------------------------------------
-- 1. Visit charge before the work
-- ---------------------------------------------------------------------------
-- Rupees of the visit charge still unpaid; NULL when no charge applies.
CREATE OR REPLACE FUNCTION public.tt_visit_charge_due(p_booking_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN p.payable_overridden THEN greatest(least(f.amount_paise / 100.0, p.amount_payable) - p.amount_paid, 0)
              ELSE greatest(f.amount_paise / 100.0 - coalesce(p.amount_paid, 0), 0) END::numeric(12,2)
  FROM public.visit_fees f LEFT JOIN public.payments p ON p.booking_id = f.booking_id
  WHERE f.booking_id = p_booking_id AND f.status NOT IN ('waived', 'refunded');
$$;

CREATE OR REPLACE FUNCTION public.tt_require_visit_paid()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_status public.visit_fee_status; v_due numeric;
BEGIN
  SELECT status INTO v_status FROM public.visit_fees WHERE booking_id = NEW.id AND status NOT IN ('waived', 'refunded');
  IF v_status = 'disputed' THEN
    RAISE EXCEPTION 'The customer says nobody came. Wait for our team to check before starting.' USING ERRCODE = 'P0001';
  ELSIF v_status = 'claimed' THEN
    RAISE EXCEPTION 'Enter the customer''s arrival code first.' USING ERRCODE = 'P0001';
  END IF;
  v_due := public.tt_visit_charge_due(NEW.id);
  IF v_due > 0 THEN
    RAISE EXCEPTION 'Collect the ₹% visit charge and record it before starting.', to_char(v_due, 'FM999999990.##') USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_booking_visit_paid ON public.bookings;
CREATE TRIGGER trg_booking_visit_paid BEFORE UPDATE OF status ON public.bookings
  FOR EACH ROW WHEN (OLD.status = 'arrived' AND NEW.status IN ('in_progress', 'awaiting_approval', 'work_completed'))
  EXECUTE FUNCTION public.tt_require_visit_paid();

CREATE OR REPLACE FUNCTION public.record_payment(
  p_booking_id uuid, p_amount numeric, p_method public.payment_method, p_reference text DEFAULT NULL,
  p_paid_at timestamptz DEFAULT NULL, p_notes text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE; p public.payments%ROWTYPE; v_tx uuid; v_rc uuid; v_no text;
  v_ref text := nullif(trim(coalesce(p_reference, '')), '');
  v_staff boolean := public.has_permission('payments.record');
  v_pro boolean; v_visit numeric;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_pro := public.is_booking_pro(b.id);
  IF NOT (v_staff OR v_pro) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_method = 'gateway' THEN
    RAISE EXCEPTION 'Online payments are recorded automatically once the payment gateway confirms them. Record the method the customer actually used.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_staff AND p_method NOT IN ('cash', 'upi') THEN RAISE EXCEPTION 'Pros can record cash or UPI payments.' USING ERRCODE = 'P0001'; END IF;
  IF NOT v_staff AND b.status NOT IN ('work_completed', 'closed', 'cancelled') THEN
    -- At the door the Pro collects the visit charge, exactly, and nothing else.
    v_visit := public.tt_visit_charge_due(b.id);
    IF b.status <> 'arrived' OR coalesce(v_visit, 0) = 0 THEN
      RAISE EXCEPTION 'Record the payment after you mark the work complete.' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.visit_fees WHERE booking_id = b.id AND status = 'confirmed') THEN
      RAISE EXCEPTION 'Enter the customer''s arrival code first.' USING ERRCODE = 'P0001';
    END IF;
    IF p_amount IS DISTINCT FROM v_visit THEN
      RAISE EXCEPTION 'Only the visit charge of ₹% is collected before the work starts.', v_visit USING ERRCODE = 'P0001';
    END IF;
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

-- Who to pay by UPI, and how much, right now. For the customer on the job and
-- the Pro holding it only; NULL when nothing is due to the Pro yet.
CREATE OR REPLACE FUNCTION public.booking_payee(p_booking_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH x AS (
    SELECT b.reference, b.status, r.bank_upi_id, r.full_name,
      CASE WHEN b.status = 'arrived'
             THEN CASE WHEN EXISTS (SELECT 1 FROM public.visit_fees f WHERE f.booking_id = b.id AND f.status = 'confirmed')
                       THEN public.tt_visit_charge_due(b.id) END
           WHEN b.status IN ('work_completed', 'closed', 'cancelled') THEN m.amount_payable - m.amount_paid END AS due
    FROM public.bookings b JOIN public.pros r ON r.id = b.pro_id LEFT JOIN public.payments m ON m.booking_id = b.id
    WHERE b.id = p_booking_id AND (b.customer_id = auth.uid() OR public.is_booking_pro(b.id)))
  SELECT jsonb_build_object('kind', CASE WHEN status = 'arrived' THEN 'visit' ELSE 'work' END,
    'amount', due, 'upi_id', bank_upi_id, 'name', full_name, 'reference', reference)
  FROM x WHERE due > 0;
$$;

-- ---------------------------------------------------------------------------
-- 2. What a Pro owes
-- ---------------------------------------------------------------------------
-- share: platform's part of confirmed visits whose money the Pro collected (the
-- job's first standing payment was recorded by the Pro, not staff or gateway).
-- A fee waived, refunded or disputed later drops out by itself.
CREATE OR REPLACE FUNCTION public.tt_pro_due(p_pro_id uuid, OUT share integer, OUT received integer, OUT submitted integer, OUT distrust boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    (SELECT coalesce(sum(f.platform_paise), 0)::integer FROM public.visit_fees f
     WHERE f.pro_id = p_pro_id AND f.status = 'confirmed' AND f.confirmed_at >= (SELECT dues_from FROM public.app_settings WHERE id)
       AND (SELECT t.recorded_by_pro FROM public.payment_transactions t JOIN public.payments m ON m.id = t.payment_id
            WHERE m.booking_id = f.booking_id AND t.status = 'succeeded' ORDER BY t.created_at, t.id LIMIT 1)),
    (SELECT coalesce(sum(amount_paise), 0)::integer FROM public.pro_due_payments WHERE pro_id = p_pro_id AND status = 'received'),
    (SELECT coalesce(sum(amount_paise), 0)::integer FROM public.pro_due_payments WHERE pro_id = p_pro_id AND status = 'submitted'),
    EXISTS (SELECT 1 FROM public.pro_due_payments WHERE pro_id = p_pro_id AND status = 'rejected');
$$;

CREATE OR REPLACE FUNCTION public.tt_pro_blocked(p_pro_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (SELECT business_upi_id IS NOT NULL FROM public.app_settings WHERE id)
    AND d.share - d.received - CASE WHEN d.distrust THEN 0 ELSE d.submitted END > 0
  FROM public.tt_pro_due(p_pro_id) d;
$$;

-- Applies when a Pro takes a job. Staff may still assign one by hand, and a free
-- revisit stays open so a customer's repair isn't held up.
CREATE OR REPLACE FUNCTION public.tt_require_dues_paid()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.tt_pro_blocked(NEW.pro_id) THEN
    RAISE EXCEPTION 'Pay our share of your last visit to take new jobs. Open the Open jobs page to pay.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_booking_dues_paid ON public.bookings;
CREATE TRIGGER trg_booking_dues_paid BEFORE UPDATE OF status ON public.bookings
  FOR EACH ROW WHEN (OLD.status = 'open' AND NEW.status = 'assigned' AND NEW.assigned_by IS NULL AND NEW.visit_fee > 0)
  EXECUTE FUNCTION public.tt_require_dues_paid();

CREATE OR REPLACE FUNCTION public.my_platform_dues()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'to_pay', CASE WHEN s.business_upi_id IS NULL THEN 0 ELSE greatest(d.share - d.received - d.submitted, 0) / 100.0 END,
    'checking', d.submitted / 100.0, 'blocked', public.tt_pro_blocked(p.id), 'rejected', d.distrust,
    'upi_id', s.business_upi_id, 'name', s.business_name,
    'payments', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM (
      SELECT id, amount_paise / 100.0 AS amount, method, reference, status, note, created_at FROM public.pro_due_payments
      WHERE pro_id = p.id ORDER BY created_at DESC LIMIT 20) x))
  FROM public.pros p CROSS JOIN public.app_settings s CROSS JOIN LATERAL public.tt_pro_due(p.id) d
  WHERE p.user_id = auth.uid() AND s.id;
$$;

-- The Pro says they paid. The amount is always the whole balance, worked out here.
CREATE OR REPLACE FUNCTION public.pay_platform_due(p_reference text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.pros%ROWTYPE; d record; v_ref text := regexp_replace(coalesce(p_reference, ''), '[[:space:]]', '', 'g'); v_amt integer; v_id uuid; u uuid;
BEGIN
  SELECT * INTO p FROM public.pros WHERE user_id = auth.uid() FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF v_ref !~ '^[0-9]{12}$' THEN RAISE EXCEPTION 'Enter the 12-digit UPI transaction number.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO d FROM public.tt_pro_due(p.id);
  v_amt := d.share - d.received - d.submitted;
  IF v_amt <= 0 THEN RAISE EXCEPTION 'You have nothing to pay right now.' USING ERRCODE = 'P0001'; END IF;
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
    PERFORM public.tt_notify(u, 'dues.submitted', p.full_name || ' paid ₹' || to_char(v_amt / 100.0, 'FM999999990.00'),
      'UPI ' || v_ref || '. Check that it reached your account.', '/admin/dues', 'pro_due_payments', v_id, 'dues.submitted:' || v_id);
  END LOOP;
  PERFORM public.tt_audit('dues.submitted', 'pro_due_payments', v_id, jsonb_build_object('pro_id', p.id, 'amount_paise', v_amt, 'reference', v_ref));
  RETURN jsonb_build_object('unlocked', NOT public.tt_pro_blocked(p.id));
END $$;

-- ---------------------------------------------------------------------------
-- 3. Staff
-- ---------------------------------------------------------------------------
-- Either answer can be corrected later, e.g. money that arrived a day late.
CREATE OR REPLACE FUNCTION public.review_due_payment(p_id uuid, p_received boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.pro_due_payments%ROWTYPE; v_to text := CASE WHEN p_received THEN 'received' ELSE 'rejected' END; v_user uuid;
BEGIN
  IF p_received IS NULL OR NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT user_id INTO v_user FROM public.pros WHERE id = (SELECT pro_id FROM public.pro_due_payments WHERE id = p_id) FOR NO KEY UPDATE;
  SELECT * INTO d FROM public.pro_due_payments WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0001'; END IF;
  IF d.status = v_to THEN RETURN; END IF;
  UPDATE public.pro_due_payments SET status = v_to, decided_by = auth.uid(), decided_at = now() WHERE id = d.id;
  PERFORM public.tt_notify(v_user, 'dues.' || v_to,
    CASE WHEN p_received THEN 'Payment received: ₹' ELSE 'Payment not received: ₹' END || to_char(d.amount_paise / 100.0, 'FM999999990.00'),
    CASE WHEN p_received THEN 'Thank you. Your account is up to date with this payment.'
         ELSE 'We could not find UPI ' || coalesce(d.reference, '') || ' in our account. Pay again, or contact support if money left your account.' END,
    '/pro/earnings', 'pro_due_payments', d.id, 'dues.' || v_to || ':' || d.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  PERFORM public.tt_audit('dues.' || v_to, 'pro_due_payments', d.id, jsonb_build_object('pro_id', d.pro_id, 'amount_paise', d.amount_paise, 'from', d.status));
END $$;

-- Cash handed to the office.
CREATE OR REPLACE FUNCTION public.record_due_cash(p_pro_id uuid, p_amount numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d record; v_paise integer := round(p_amount * 100); v_id uuid; v_user uuid;
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT user_id INTO v_user FROM public.pros WHERE id = p_pro_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pro not found.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO d FROM public.tt_pro_due(p_pro_id);
  IF v_paise IS NULL OR v_paise <= 0 OR v_paise > d.share - d.received - d.submitted THEN
    RAISE EXCEPTION 'Enter an amount up to what this Pro owes.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.pro_due_payments(pro_id, amount_paise, method, status, created_by, decided_by, decided_at)
  VALUES (p_pro_id, v_paise, 'cash', 'received', auth.uid(), auth.uid(), now()) RETURNING id INTO v_id;
  PERFORM public.tt_notify(v_user, 'dues.received', 'Payment received: ₹' || to_char(v_paise / 100.0, 'FM999999990.00'), 'Paid in cash to our office.',
    '/pro/earnings', 'pro_due_payments', v_id, 'dues.received:' || v_id);
  PERFORM public.tt_audit('dues.cash', 'pro_due_payments', v_id, jsonb_build_object('pro_id', p_pro_id, 'amount_paise', v_paise));
END $$;

CREATE OR REPLACE FUNCTION public.platform_dues(p_pro_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission('visit_fees.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.owed DESC, x.name), '[]'::jsonb) FROM (
    SELECT p.id, p.full_name AS name, p.phone, p.status, greatest(d.share - d.received - d.submitted, 0) / 100.0 AS owed,
      d.received / 100.0 AS received, d.submitted / 100.0 AS checking,
      (SELECT max(f.confirmed_at) FROM public.visit_fees f WHERE f.pro_id = p.id AND f.status = 'confirmed') AS last_visit_at
    FROM public.pros p CROSS JOIN LATERAL public.tt_pro_due(p.id) d
    WHERE (p_pro_id IS NULL OR p.id = p_pro_id) AND (d.share > 0 OR d.received > 0 OR d.submitted > 0)) x);
END $$;

REVOKE ALL ON FUNCTION public.tt_dues_start(), public.tt_visit_charge_due(uuid), public.tt_require_visit_paid(), public.tt_pro_due(uuid),
  public.tt_pro_blocked(uuid), public.tt_require_dues_paid() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.booking_payee(uuid), public.my_platform_dues(), public.pay_platform_due(text), public.review_due_payment(uuid, boolean),
  public.record_due_cash(uuid, numeric), public.platform_dues(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_payee(uuid), public.my_platform_dues(), public.pay_platform_due(text), public.review_due_payment(uuid, boolean),
  public.record_due_cash(uuid, numeric), public.platform_dues(uuid) TO authenticated;

COMMIT;
