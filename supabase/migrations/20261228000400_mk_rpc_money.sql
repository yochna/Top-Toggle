-- =============================================================================
-- Tap & Toggle marketplace — 5/6 Estimates, payments, receipts, refunds,
-- ratings, complaints and revisits.
--
-- Payments are recorded by hand (cash, UPI, bank transfer, card) by the Pro who
-- did the job or by finance staff. The 'gateway' method is refused until an
-- online payment integration exists, so no online payment can be faked.
-- =============================================================================

-- What the customer owes: base price snapshot plus approved estimates.
--   free        → approved estimates only
--   fixed       → base + approved estimates
--   inspection  → base (visit charge) + approved estimates
--   labour / quotation → approved estimates, or the base if none
CREATE OR REPLACE FUNCTION public.tt_computed_payable(p_booking_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH b AS (SELECT pricing_type, base_amount FROM public.bookings WHERE id = p_booking_id),
       e AS (SELECT coalesce(sum(total_amount), 0) AS approved, count(*) AS n
             FROM public.booking_estimates WHERE booking_id = p_booking_id AND status = 'approved')
  SELECT CASE b.pricing_type
    WHEN 'free' THEN e.approved
    WHEN 'fixed' THEN b.base_amount + e.approved
    WHEN 'inspection' THEN b.base_amount + e.approved
    ELSE CASE WHEN e.n > 0 THEN e.approved ELSE b.base_amount END
  END FROM b, e;
$$;
REVOKE ALL ON FUNCTION public.tt_computed_payable(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_payment_status(p public.payments)
RETURNS public.payment_status LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p.amount_paid = 0 AND p.amount_refunded > 0 THEN 'refunded'::public.payment_status
    WHEN p.amount_payable > 0 AND p.amount_paid = p.amount_payable THEN 'paid'
    WHEN p.amount_paid > 0 THEN 'partially_paid'
    ELSE 'pending'
  END;
$$;

CREATE OR REPLACE FUNCTION public.tt_sync_payment(p_booking_id uuid)
RETURNS public.payments LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.payments%ROWTYPE; v_due numeric := public.tt_computed_payable(p_booking_id);
BEGIN
  INSERT INTO public.payments(booking_id, amount_payable, created_by) VALUES (p_booking_id, v_due, auth.uid())
  ON CONFLICT (booking_id) DO NOTHING;
  SELECT * INTO p FROM public.payments WHERE booking_id = p_booking_id FOR UPDATE;
  IF NOT p.payable_overridden AND p.amount_payable <> v_due THEN p.amount_payable := greatest(v_due, p.amount_paid); END IF;
  p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_payable = p.amount_payable, status = p.status WHERE id = p.id;
  RETURN p;
END $$;
REVOKE ALL ON FUNCTION public.tt_sync_payment(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tt_booking_payment_on_complete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM public.tt_sync_payment(NEW.id); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.tt_booking_payment_on_complete() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_booking_payment_on_complete ON public.bookings;
CREATE TRIGGER trg_booking_payment_on_complete AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW WHEN (NEW.status = 'work_completed' AND OLD.status IS DISTINCT FROM 'work_completed')
  EXECUTE FUNCTION public.tt_booking_payment_on_complete();

-- ---------------------------------------------------------------------------
-- Estimates
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_estimate(p_booking_id uuid, p_description text, p_items jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE; v_from public.booking_status; v_version integer; v_id uuid; it jsonb;
  v_kind public.estimate_item_kind; v_qty numeric; v_price numeric; v_lab numeric := 0; v_mat numeric := 0; v_add numeric := 0;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT (public.is_booking_pro(b.id) OR public.has_permission('bookings.manage')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF b.status NOT IN ('arrived', 'in_progress', 'awaiting_approval') THEN
    RAISE EXCEPTION 'An estimate can be sent once the Pro is on site.' USING ERRCODE = 'P0001';
  END IF;
  IF length(trim(coalesce(p_description, ''))) < 3 THEN RAISE EXCEPTION 'Describe the work in the estimate.' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Add between 1 and 30 lines.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.booking_estimates SET status = 'superseded' WHERE booking_id = b.id AND status = 'pending';
  SELECT coalesce(max(version), 0) + 1 INTO v_version FROM public.booking_estimates WHERE booking_id = b.id;
  INSERT INTO public.booking_estimates(booking_id, pro_id, version, description, created_by)
  VALUES (b.id, b.pro_id, v_version, trim(p_description), auth.uid()) RETURNING id INTO v_id;
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    BEGIN
      v_kind := (it->>'kind')::public.estimate_item_kind; v_qty := (it->>'quantity')::numeric; v_price := (it->>'unit_price')::numeric;
    EXCEPTION WHEN others THEN RAISE EXCEPTION 'Each line needs a type, quantity and price.' USING ERRCODE = 'P0001';
    END;
    IF length(trim(coalesce(it->>'description', ''))) NOT BETWEEN 2 AND 200 OR v_qty IS NULL OR v_qty <= 0 OR v_qty > 1000
       OR v_price IS NULL OR v_price < 0 OR v_price > 1000000 THEN
      RAISE EXCEPTION 'Check the lines: each needs a description, a quantity above 0 and a price.' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.estimate_items(estimate_id, kind, description, quantity, unit_price)
    VALUES (v_id, v_kind, trim(it->>'description'), v_qty, v_price);
    CASE v_kind
      WHEN 'labour' THEN v_lab := v_lab + round(v_qty * v_price, 2);
      WHEN 'material' THEN v_mat := v_mat + round(v_qty * v_price, 2);
      ELSE v_add := v_add + round(v_qty * v_price, 2);
    END CASE;
  END LOOP;
  UPDATE public.booking_estimates SET labour_amount = v_lab, material_amount = v_mat, additional_amount = v_add WHERE id = v_id;
  v_from := b.status;
  UPDATE public.bookings SET status = 'awaiting_approval' WHERE id = b.id RETURNING * INTO b;
  PERFORM public.tt_booking_history(b, v_from, 'estimate_submitted', 'Estimate v' || v_version || ': ₹' || to_char(v_lab + v_mat + v_add, 'FM9999999990.00'));
  PERFORM public.tt_notify_booking(b.id, 'estimate.submitted', b.reference || ': estimate to approve',
    'Estimate of ₹' || to_char(v_lab + v_mat + v_add, 'FM9999999990.00') || ' needs your approval before work continues.', true, false, false);
  PERFORM public.tt_audit('estimate.submitted', 'booking_estimates', v_id, jsonb_build_object('booking_id', b.id, 'version', v_version, 'total', v_lab + v_mat + v_add));
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.submit_estimate(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_estimate(uuid, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_estimate(p_estimate_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  e public.booking_estimates%ROWTYPE; b public.bookings%ROWTYPE; v_cust boolean; v_office boolean;
  v_from public.booking_status; v_note text := nullif(trim(coalesce(p_note, '')), '');
BEGIN
  SELECT * INTO e FROM public.booking_estimates WHERE id = p_estimate_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = e.booking_id FOR UPDATE;
  v_cust := b.customer_id = auth.uid();
  v_office := public.has_permission('bookings.manage');
  IF NOT (v_cust OR v_office) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF e.status <> 'pending' OR b.status <> 'awaiting_approval' THEN
    RAISE EXCEPTION 'This estimate is no longer waiting for a decision.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_cust AND (v_note IS NULL OR length(v_note) < 3) THEN
    RAISE EXCEPTION 'Note how the customer gave their decision (e.g. "Approved by phone").' USING ERRCODE = 'P0001';
  END IF;
  IF NOT p_approve AND (v_note IS NULL OR length(v_note) < 3) THEN RAISE EXCEPTION 'Please say why the estimate is rejected.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.booking_estimates SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END::public.estimate_status, decided_at = now() WHERE id = e.id;
  INSERT INTO public.estimate_approvals(estimate_id, decision, note, decided_by)
  VALUES (e.id, CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END::public.estimate_status, v_note, auth.uid());
  v_from := b.status;
  UPDATE public.bookings SET status = 'in_progress' WHERE id = b.id RETURNING * INTO b;
  PERFORM public.tt_booking_history(b, v_from, CASE WHEN p_approve THEN 'estimate_approved' ELSE 'estimate_rejected' END,
    concat_ws(' — ', 'Estimate v' || e.version || CASE WHEN p_approve THEN ' approved' ELSE ' rejected' END, v_note));
  IF p_approve THEN PERFORM public.tt_sync_payment(b.id); END IF;
  PERFORM public.tt_notify_booking(b.id, CASE WHEN p_approve THEN 'estimate.approved' ELSE 'estimate.rejected' END,
    b.reference || ': estimate ' || CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    coalesce(v_note, CASE WHEN p_approve THEN 'Go ahead with the work.' ELSE 'The customer did not approve the estimate.' END),
    NOT v_cust, false, true);
  PERFORM public.tt_audit(CASE WHEN p_approve THEN 'estimate.approved' ELSE 'estimate.rejected' END, 'booking_estimates', e.id,
    jsonb_build_object('booking_id', b.id, 'total', e.total_amount, 'on_behalf', NOT v_cust, 'note', v_note));
END $$;
REVOKE ALL ON FUNCTION public.decide_estimate(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_estimate(uuid, boolean, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_amount_payable(p_booking_id uuid, p_amount numeric, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.payments%ROWTYPE; v_old numeric;
BEGIN
  IF NOT public.has_permission('payments.record') OR NOT EXISTS (SELECT 1 FROM public.bookings WHERE id = p_booking_id) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason for changing the amount.' USING ERRCODE = 'P0001'; END IF;
  IF p_amount IS NULL OR p_amount < 0 OR p_amount > 10000000 THEN RAISE EXCEPTION 'Enter a valid amount.' USING ERRCODE = 'P0001'; END IF;
  p := public.tt_sync_payment(p_booking_id);
  IF p_amount < p.amount_paid THEN
    RAISE EXCEPTION 'The amount cannot be less than what has already been collected (₹%). Refund first.', p.amount_paid USING ERRCODE = 'P0001';
  END IF;
  v_old := p.amount_payable; p.amount_payable := round(p_amount, 2); p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_payable = p.amount_payable, payable_overridden = true, status = p.status, notes = trim(p_reason) WHERE id = p.id;
  PERFORM public.tt_audit('payment.payable_changed', 'payments', p.id,
    jsonb_build_object('booking_id', p_booking_id, 'from', v_old, 'to', p.amount_payable, 'reason', trim(p_reason)));
END $$;
REVOKE ALL ON FUNCTION public.set_amount_payable(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_amount_payable(uuid, numeric, text) TO authenticated;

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
    RAISE EXCEPTION 'Online payments are not enabled. Record the method the customer actually used.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_staff AND p_method NOT IN ('cash', 'upi') THEN RAISE EXCEPTION 'Pros can record cash or UPI payments.' USING ERRCODE = 'P0001'; END IF;
  IF NOT v_staff AND b.status NOT IN ('work_completed', 'closed') THEN
    RAISE EXCEPTION 'Record the payment after you mark the work complete.' USING ERRCODE = 'P0001';
  END IF;
  IF b.status = 'cancelled' THEN RAISE EXCEPTION 'This job is cancelled.' USING ERRCODE = 'P0001'; END IF;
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
REVOKE ALL ON FUNCTION public.record_payment(uuid, numeric, public.payment_method, text, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_payment(uuid, numeric, public.payment_method, text, timestamptz, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.void_payment(p_transaction_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.payment_transactions%ROWTYPE; p public.payments%ROWTYPE;
BEGIN
  IF NOT public.has_permission('payments.refund') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO t FROM public.payment_transactions WHERE id = p_transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0001'; END IF;
  IF t.status <> 'succeeded' THEN RAISE EXCEPTION 'This entry is already void.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason for voiding.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM public.payments WHERE id = t.payment_id FOR UPDATE;
  IF p.amount_paid < t.amount THEN RAISE EXCEPTION 'Part of this payment was refunded; it cannot be voided.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.payment_transactions SET status = 'voided', notes = concat_ws(' | ', notes, 'Voided: ' || trim(p_reason)) WHERE id = t.id;
  p.amount_paid := p.amount_paid - t.amount; p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_paid = p.amount_paid, status = p.status WHERE id = p.id;
  PERFORM public.tt_audit('payment.voided', 'payment_transactions', t.id, jsonb_build_object('booking_id', p.booking_id, 'amount', t.amount, 'reason', trim(p_reason)));
END $$;
REVOKE ALL ON FUNCTION public.void_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_payment(uuid, text) TO authenticated;

-- A refund lowers both what was paid and what is due, so no balance re-opens.
CREATE OR REPLACE FUNCTION public.record_refund(p_booking_id uuid, p_amount numeric, p_reason text, p_reference text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; p public.payments%ROWTYPE; v_id uuid;
BEGIN
  IF NOT public.has_permission('payments.refund') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason for the refund.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM public.payments WHERE booking_id = b.id FOR UPDATE;
  IF NOT FOUND OR p.amount_paid <= 0 THEN RAISE EXCEPTION 'Nothing has been collected for this job.' USING ERRCODE = 'P0001'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR round(p_amount, 2) > p.amount_paid THEN
    RAISE EXCEPTION 'Refund must be more than 0 and at most ₹%.', p.amount_paid USING ERRCODE = 'P0001';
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
REVOKE ALL ON FUNCTION public.record_refund(uuid, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_refund(uuid, numeric, text, text) TO authenticated;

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
    'booking', jsonb_build_object('reference', b.reference, 'service', c.name, 'issue', sc.name, 'address', b.address, 'completed_at', b.completed_at),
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
REVOKE ALL ON FUNCTION public.receipt_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receipt_details(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Ratings
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_review(p_booking_id uuid, p_rating integer, p_comment text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; v_id uuid; u uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR b.customer_id <> auth.uid() THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status <> 'closed' THEN RAISE EXCEPTION 'You can rate the Pro once the job is closed.' USING ERRCODE = 'P0001'; END IF;
  IF p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Choose 1 to 5 stars.' USING ERRCODE = 'P0001'; END IF;
  IF length(coalesce(p_comment, '')) > 1000 THEN RAISE EXCEPTION 'Keep the comment under 1000 characters.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.reviews(booking_id, pro_id, rating, comment, created_by)
  VALUES (b.id, b.pro_id, p_rating, nullif(trim(coalesce(p_comment, '')), ''), auth.uid())
  ON CONFLICT (booking_id) DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'This job has already been rated.' USING ERRCODE = 'P0001'; END IF;
  IF b.pro_id IS NOT NULL THEN
    UPDATE public.pros SET
      rating_avg = (SELECT round(avg(rating)::numeric, 2) FROM public.reviews WHERE pro_id = b.pro_id),
      rating_count = (SELECT count(*) FROM public.reviews WHERE pro_id = b.pro_id)
    WHERE id = b.pro_id;
    SELECT user_id INTO u FROM public.pros WHERE id = b.pro_id;
    PERFORM public.tt_notify(u, 'review.received', b.reference || ': you got ' || p_rating || '★',
      coalesce(nullif(trim(p_comment), ''), 'Your customer rated the job.'), '/pro/jobs/' || b.id, 'bookings', b.id, 'review:' || b.id);
  END IF;
  IF p_rating <= 2 THEN
    FOR u IN SELECT public.tt_users_with_permission('complaints.view') LOOP
      PERFORM public.tt_notify(u, 'review.low', b.reference || ': ' || p_rating || '-star rating',
        coalesce(nullif(trim(p_comment), ''), 'A customer left a low rating.'), '/admin/jobs/' || b.id, 'bookings', b.id, 'review.low:' || b.id);
    END LOOP;
  END IF;
  PERFORM public.tt_audit('review.submitted', 'reviews', v_id, jsonb_build_object('booking_id', b.id, 'rating', p_rating));
END $$;
REVOKE ALL ON FUNCTION public.submit_review(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_review(uuid, integer, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Complaints
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_notify_complaint(p_complaint_id uuid, p_event text, p_title text, p_body text, p_customer boolean, p_staff boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints%ROWTYPE; u uuid;
  v_key text := p_event || ':' || p_complaint_id::text || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS');
BEGIN
  SELECT * INTO c FROM public.complaints WHERE id = p_complaint_id;
  IF p_customer THEN PERFORM public.tt_notify(c.customer_id, p_event, p_title, p_body, '/app/complaints/' || c.id, 'complaints', c.id, v_key); END IF;
  IF p_staff THEN
    FOR u IN SELECT public.tt_users_with_permission('complaints.view') LOOP
      PERFORM public.tt_notify(u, p_event, p_title, p_body, '/admin/complaints/' || c.id, 'complaints', c.id, v_key);
    END LOOP;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.tt_notify_complaint(uuid, text, text, text, boolean, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.raise_complaint(p_booking_id uuid, p_subject text, p_description text, p_wants_revisit boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; v_ref text; c public.complaints%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_booking_id IS NOT NULL THEN
    SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
    IF NOT FOUND OR b.customer_id <> auth.uid() THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
    IF EXISTS (SELECT 1 FROM public.complaints WHERE booking_id = b.id AND status IN ('open', 'in_review', 'escalated')) THEN
      RAISE EXCEPTION 'There is already an open complaint for this job.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF length(trim(coalesce(p_subject, ''))) NOT BETWEEN 3 AND 160 THEN RAISE EXCEPTION 'Add a short subject.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_description, ''))) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Describe the problem.' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.complaints WHERE customer_id = auth.uid() AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Too many complaints today. Please contact support.' USING ERRCODE = 'P0001';
  END IF;
  v_ref := public.tt_next_reference('complaint', 'CMP');
  INSERT INTO public.complaints(reference, booking_id, customer_id, pro_id, category_id, subject, description, wants_revisit, created_by)
  VALUES (v_ref, b.id, auth.uid(), b.pro_id, b.category_id, trim(p_subject), trim(p_description),
    coalesce(p_wants_revisit, false) AND b.id IS NOT NULL, auth.uid())
  RETURNING * INTO c;
  INSERT INTO public.complaint_history(complaint_id, from_status, to_status, note, actor_id) VALUES (c.id, NULL, 'open', 'Complaint raised', auth.uid());
  PERFORM public.tt_notify_complaint(c.id, 'complaint.raised', 'New complaint ' || v_ref, trim(p_subject), false, true);
  PERFORM public.tt_audit('complaint.raised', 'complaints', c.id, jsonb_build_object('reference', v_ref, 'booking_id', b.id));
  RETURN jsonb_build_object('id', c.id, 'reference', v_ref);
END $$;
REVOKE ALL ON FUNCTION public.raise_complaint(uuid, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.raise_complaint(uuid, text, text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_complaint(p_complaint_id uuid, p_to public.complaint_status, p_note text, p_internal boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c public.complaints%ROWTYPE; v_office boolean := public.has_permission('complaints.manage'); v_owner boolean; v_ok boolean;
  v_from public.complaint_status; v_note text := nullif(trim(coalesce(p_note, '')), '');
BEGIN
  SELECT * INTO c FROM public.complaints WHERE id = p_complaint_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_owner := c.customer_id = auth.uid();
  IF NOT (v_office OR v_owner) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_from := c.status;
  IF p_to = v_from THEN
    IF v_note IS NULL THEN RETURN; END IF;
    IF NOT v_office AND v_from NOT IN ('open', 'in_review', 'escalated') THEN
      RAISE EXCEPTION 'This complaint is closed. Reopen it to add a comment.' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    v_ok := CASE
      WHEN v_from = 'open' AND p_to IN ('in_review', 'escalated', 'resolved', 'rejected') THEN v_office
      WHEN v_from = 'in_review' AND p_to IN ('escalated', 'resolved', 'rejected') THEN v_office
      WHEN v_from = 'escalated' AND p_to IN ('in_review', 'resolved', 'rejected') THEN v_office
      WHEN v_from IN ('resolved', 'rejected') AND p_to = 'open' THEN v_office OR (v_owner AND c.resolved_at > now() - interval '14 days')
      ELSE false END;
    IF NOT v_ok THEN RAISE EXCEPTION 'This complaint cannot move from % to %.', v_from, p_to USING ERRCODE = 'P0001'; END IF;
    IF p_to IN ('resolved', 'rejected') AND (v_note IS NULL OR length(v_note) < 3) THEN RAISE EXCEPTION 'Explain the outcome for the customer.' USING ERRCODE = 'P0001'; END IF;
    IF p_to = 'open' AND (v_note IS NULL OR length(v_note) < 3) THEN RAISE EXCEPTION 'Say why the complaint is being reopened.' USING ERRCODE = 'P0001'; END IF;
  END IF;
  IF p_internal AND NOT v_office THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_internal AND p_to IN ('resolved', 'rejected') AND p_to <> v_from THEN RAISE EXCEPTION 'The outcome must be visible to the customer.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.complaints SET status = p_to,
    resolution = CASE WHEN p_to IN ('resolved', 'rejected') AND p_to <> v_from THEN v_note WHEN p_to = 'open' THEN NULL ELSE resolution END,
    resolved_at = CASE WHEN p_to IN ('resolved', 'rejected') AND p_to <> v_from THEN now() WHEN p_to = 'open' THEN NULL ELSE resolved_at END
  WHERE id = c.id;
  INSERT INTO public.complaint_history(complaint_id, from_status, to_status, note, customer_visible, actor_id)
  VALUES (c.id, v_from, p_to, v_note, NOT coalesce(p_internal, false), auth.uid());
  IF NOT coalesce(p_internal, false) THEN
    PERFORM public.tt_notify_complaint(c.id, 'complaint.' || p_to::text,
      c.reference || CASE WHEN p_to = v_from THEN ': new comment' ELSE ': ' || replace(p_to::text, '_', ' ') END,
      coalesce(v_note, 'Status updated.'), v_office, v_owner);
  END IF;
  PERFORM public.tt_audit('complaint.updated', 'complaints', c.id, jsonb_build_object('from', v_from, 'to', p_to, 'internal', coalesce(p_internal, false)));
END $$;
REVOKE ALL ON FUNCTION public.update_complaint(uuid, public.complaint_status, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_complaint(uuid, public.complaint_status, text, boolean) TO authenticated;

-- Free revisit: offered to the original Pro first (if still approved), then to
-- the whole pool when the offer window passes.
CREATE OR REPLACE FUNCTION public.create_revisit(p_complaint_id uuid, p_date date, p_slot time)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c public.complaints%ROWTYPE; o public.bookings%ROWTYPE; n public.bookings%ROWTYPE; s public.app_settings := public.tt_settings();
  v_range tstzrange; v_ref text; v_offer uuid; u uuid;
BEGIN
  IF NOT public.has_permission('complaints.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.complaints WHERE id = p_complaint_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Complaint not found.' USING ERRCODE = 'P0001'; END IF;
  IF c.booking_id IS NULL THEN RAISE EXCEPTION 'This complaint is not about a job.' USING ERRCODE = 'P0001'; END IF;
  IF c.revisit_booking_id IS NOT NULL THEN RAISE EXCEPTION 'A revisit is already booked.' USING ERRCODE = 'P0001'; END IF;
  IF c.status NOT IN ('open', 'in_review', 'escalated') THEN RAISE EXCEPTION 'The complaint is closed.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO o FROM public.bookings WHERE id = c.booking_id;
  v_range := public.tt_check_slot(p_date, p_slot);
  SELECT id INTO v_offer FROM public.pros WHERE id = o.pro_id AND status = 'approved';
  v_ref := public.tt_next_reference('booking', 'TT');
  INSERT INTO public.bookings(reference, customer_id, address_id, address, pincode, lat, lng, source, category_id, subcategory_id,
    description, priority, status, preferred_start, preferred_end, pricing_type, base_amount, revisit_of, offered_pro_id, offer_expires_at)
  VALUES (v_ref, o.customer_id, o.address_id, o.address, o.pincode, o.lat, o.lng, 'staff', o.category_id, o.subcategory_id,
    'Revisit for complaint ' || c.reference || ' (' || o.reference || '): ' || left(c.description, 1900), 'normal', 'open',
    lower(v_range), upper(v_range), 'free', 0, o.id, v_offer,
    CASE WHEN v_offer IS NOT NULL THEN now() + make_interval(mins => s.revisit_offer_minutes) END)
  RETURNING * INTO n;
  PERFORM public.tt_booking_history(n, NULL, 'created', 'Free revisit booked by support for complaint ' || c.reference || '.');
  IF v_offer IS NOT NULL THEN
    SELECT user_id INTO u FROM public.pros WHERE id = v_offer;
    PERFORM public.tt_notify(u, 'job.revisit_offer', 'Revisit offered to you · ' || v_ref,
      'Your customer from ' || o.reference || ' needs a revisit (free). Claim it within ' || s.revisit_offer_minutes || ' minutes.',
      '/pro/pool', 'bookings', n.id, 'revisit:' || n.id);
  ELSE
    PERFORM public.tt_notify_pool(n.id);
  END IF;
  UPDATE public.complaints SET revisit_booking_id = n.id,
    status = CASE WHEN status = 'open' THEN 'in_review'::public.complaint_status ELSE status END WHERE id = c.id;
  INSERT INTO public.complaint_history(complaint_id, from_status, to_status, note, actor_id)
  VALUES (c.id, c.status, CASE WHEN c.status = 'open' THEN 'in_review'::public.complaint_status ELSE c.status END, 'Free revisit booked: ' || v_ref, auth.uid());
  PERFORM public.tt_notify_complaint(c.id, 'complaint.revisit', c.reference || ': revisit booked',
    'A free revisit has been booked (' || v_ref || ') for ' || public.tt_fmt_when(lower(v_range)) || '.', true, false);
  PERFORM public.tt_audit('complaint.revisit_booked', 'complaints', c.id, jsonb_build_object('booking_id', n.id, 'offered_pro_id', v_offer));
  RETURN jsonb_build_object('id', n.id, 'reference', v_ref, 'offered_to', v_offer);
END $$;
REVOKE ALL ON FUNCTION public.create_revisit(uuid, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_revisit(uuid, date, time) TO authenticated;
