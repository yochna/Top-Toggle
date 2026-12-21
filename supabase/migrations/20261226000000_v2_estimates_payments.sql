-- =============================================================================
-- Tap & Toggle v2 — Phase 4: estimates, manual payments, receipts, refunds,
-- reviews and complaints.
--
-- Same rules as Phase 3: clients only read these tables; every write goes
-- through a SECURITY DEFINER RPC that checks rights, writes history, notifies
-- and audits in one transaction.
--
-- Payments are recorded manually by the society office (cash, UPI, bank
-- transfer, card on a terminal). Online gateway payments are NOT implemented:
-- record_payment refuses method 'gateway', and the schema only lets a gateway
-- transaction succeed once a signature has been verified server-side.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Payable amount
-- ---------------------------------------------------------------------------
-- What the resident owes for a booking, from the price snapshot taken at
-- booking time plus estimates the resident approved:
--   free        0 (approved extras still count)
--   fixed       price + approved extras
--   inspection  inspection charge + approved estimate
--   labour      approved estimate, or the labour charge if none
--   quotation   approved estimate, or the visit charge if none
-- The office can override it (set_amount_payable) with a reason.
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
  END
  FROM b, e;
$$;
REVOKE ALL ON FUNCTION public.tt_computed_payable(uuid) FROM PUBLIC, anon, authenticated;

ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS payable_overridden boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.tt_payment_status(p public.payments)
RETURNS public.payment_status LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p.amount_paid = 0 AND p.amount_refunded > 0 THEN 'refunded'::public.payment_status
    WHEN p.amount_payable > 0 AND p.amount_paid = p.amount_payable THEN 'paid'
    WHEN p.amount_paid > 0 THEN 'partially_paid'
    ELSE 'pending'
  END;
$$;

-- Ensures the ledger row exists and its payable follows the booking (unless
-- the office overrode it). Returns the row, locked.
CREATE OR REPLACE FUNCTION public.tt_sync_payment(p_booking_id uuid)
RETURNS public.payments LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p public.payments%ROWTYPE;
  v_due numeric := public.tt_computed_payable(p_booking_id);
BEGIN
  INSERT INTO public.payments(society_id, booking_id, amount_payable, created_by)
  SELECT society_id, id, v_due, auth.uid() FROM public.bookings WHERE id = p_booking_id
  ON CONFLICT (booking_id) DO NOTHING;
  SELECT * INTO p FROM public.payments WHERE booking_id = p_booking_id FOR UPDATE;
  IF NOT p.payable_overridden AND p.amount_payable <> v_due THEN
    -- Never drop below what has already been collected.
    p.amount_payable := greatest(v_due, p.amount_paid);
  END IF;
  p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_payable = p.amount_payable, status = p.status, updated_at = now(), updated_by = auth.uid()
  WHERE id = p.id;
  RETURN p;
END $$;
REVOKE ALL ON FUNCTION public.tt_sync_payment(uuid) FROM PUBLIC, anon, authenticated;

-- Open the ledger when work is completed (covers fixed/inspection jobs with no estimate).
CREATE OR REPLACE FUNCTION public.tt_booking_payment_on_complete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.tt_sync_payment(NEW.id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_booking_payment_on_complete ON public.bookings;
CREATE TRIGGER trg_booking_payment_on_complete AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW WHEN (NEW.status = 'work_completed' AND OLD.status IS DISTINCT FROM 'work_completed')
  EXECUTE FUNCTION public.tt_booking_payment_on_complete();

-- ---------------------------------------------------------------------------
-- Estimates
-- ---------------------------------------------------------------------------
-- p_items: [{"kind":"labour|material|additional","description":"…","quantity":1,"unit_price":250}, …]
CREATE OR REPLACE FUNCTION public.submit_estimate(p_booking_id uuid, p_description text, p_items jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  v_from public.booking_status;
  v_tech uuid;
  v_office boolean;
  v_version integer;
  v_id uuid;
  it jsonb;
  v_kind public.estimate_item_kind;
  v_qty numeric;
  v_price numeric;
  v_lab numeric := 0; v_mat numeric := 0; v_add numeric := 0;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND OR NOT public.can_view_booking(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_office := public.has_permission(b.society_id, 'bookings.manage');
  v_tech := public.current_technician_id(b.society_id);
  IF NOT v_office AND NOT (v_tech IS NOT NULL AND v_tech = b.technician_id AND EXISTS (
      SELECT 1 FROM public.booking_assignments a WHERE a.booking_id = b.id AND a.technician_id = v_tech AND a.status = 'accepted')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF b.status NOT IN ('arrived', 'in_progress', 'awaiting_approval') THEN
    RAISE EXCEPTION 'An estimate can be sent once the technician is on site.' USING ERRCODE = 'P0001';
  END IF;
  IF length(trim(coalesce(p_description, ''))) < 3 THEN RAISE EXCEPTION 'Describe the work in the estimate.' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Add between 1 and 30 lines.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.booking_estimates SET status = 'superseded' WHERE booking_id = b.id AND status = 'pending';
  SELECT coalesce(max(version), 0) + 1 INTO v_version FROM public.booking_estimates WHERE booking_id = b.id;
  INSERT INTO public.booking_estimates(society_id, booking_id, technician_id, version, description, created_by)
  VALUES (b.society_id, b.id, b.technician_id, v_version, trim(p_description), auth.uid()) RETURNING id INTO v_id;

  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    BEGIN
      v_kind := (it->>'kind')::public.estimate_item_kind;
      v_qty := (it->>'quantity')::numeric;
      v_price := (it->>'unit_price')::numeric;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Each line needs a type, quantity and price.' USING ERRCODE = 'P0001';
    END;
    IF length(trim(coalesce(it->>'description', ''))) NOT BETWEEN 2 AND 200 OR v_qty IS NULL OR v_qty <= 0 OR v_qty > 1000
       OR v_price IS NULL OR v_price < 0 OR v_price > 1000000 THEN
      RAISE EXCEPTION 'Check the lines: each needs a description, a quantity above 0 and a price.' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.estimate_items(society_id, estimate_id, kind, description, quantity, unit_price)
    VALUES (b.society_id, v_id, v_kind, trim(it->>'description'), v_qty, v_price);
    CASE v_kind
      WHEN 'labour' THEN v_lab := v_lab + round(v_qty * v_price, 2);
      WHEN 'material' THEN v_mat := v_mat + round(v_qty * v_price, 2);
      ELSE v_add := v_add + round(v_qty * v_price, 2);
    END CASE;
  END LOOP;
  UPDATE public.booking_estimates SET labour_amount = v_lab, material_amount = v_mat, additional_amount = v_add WHERE id = v_id;

  v_from := b.status;
  UPDATE public.bookings SET status = 'awaiting_approval', updated_by = auth.uid() WHERE id = b.id RETURNING * INTO b;
  PERFORM public.tt_booking_history(b, v_from, 'estimate_submitted',
    'Estimate v' || v_version || ': ' || to_char(v_lab + v_mat + v_add, 'FM9999999990.00'));
  PERFORM public.tt_notify_booking(b.id, 'estimate.submitted', b.reference || ': estimate to approve',
    'Estimate of ₹' || to_char(v_lab + v_mat + v_add, 'FM9999999990.00') || ' needs your approval before work continues.', true, true, false);
  PERFORM public.tt_audit(b.society_id, 'estimate.submitted', 'booking_estimates', v_id,
    jsonb_build_object('booking_id', b.id, 'version', v_version, 'total', v_lab + v_mat + v_add));
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.submit_estimate(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_estimate(uuid, text, jsonb) TO authenticated;

-- Resident (or the office on their behalf, with a note) approves or rejects.
-- Either way work resumes as in_progress: after a rejection the technician can
-- send a revised estimate, finish what was agreed, or the office cancels.
CREATE OR REPLACE FUNCTION public.decide_estimate(p_estimate_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  e public.booking_estimates%ROWTYPE;
  b public.bookings%ROWTYPE;
  v_res boolean;
  v_office boolean;
  v_from public.booking_status;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
BEGIN
  SELECT * INTO e FROM public.booking_estimates WHERE id = p_estimate_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = e.booking_id FOR UPDATE;
  v_res := public.is_booking_resident(b.id);
  v_office := public.has_permission(b.society_id, 'bookings.manage');
  IF NOT (v_res OR v_office) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF e.status <> 'pending' OR b.status <> 'awaiting_approval' THEN
    RAISE EXCEPTION 'This estimate is no longer waiting for a decision.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_res AND (v_note IS NULL OR length(v_note) < 3) THEN
    RAISE EXCEPTION 'Note how the resident gave their decision (e.g. "Approved by phone").' USING ERRCODE = 'P0001';
  END IF;
  IF NOT p_approve AND (v_note IS NULL OR length(v_note) < 3) THEN
    RAISE EXCEPTION 'Please say why the estimate is rejected.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.booking_estimates SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END::public.estimate_status, decided_at = now()
  WHERE id = e.id;
  INSERT INTO public.estimate_approvals(society_id, estimate_id, decision, note, decided_by)
  VALUES (b.society_id, e.id, CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END::public.estimate_status, v_note, auth.uid());

  v_from := b.status;
  UPDATE public.bookings SET status = 'in_progress', updated_by = auth.uid() WHERE id = b.id RETURNING * INTO b;
  PERFORM public.tt_booking_history(b, v_from, CASE WHEN p_approve THEN 'estimate_approved' ELSE 'estimate_rejected' END,
    concat_ws(' — ', 'Estimate v' || e.version || CASE WHEN p_approve THEN ' approved' ELSE ' rejected' END, v_note));
  IF p_approve THEN PERFORM public.tt_sync_payment(b.id); END IF;
  PERFORM public.tt_notify_booking(b.id, CASE WHEN p_approve THEN 'estimate.approved' ELSE 'estimate.rejected' END,
    b.reference || ': estimate ' || CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    coalesce(v_note, CASE WHEN p_approve THEN 'Go ahead with the work.' ELSE 'The resident did not approve the estimate.' END),
    NOT v_res, true, true);
  PERFORM public.tt_audit(b.society_id, CASE WHEN p_approve THEN 'estimate.approved' ELSE 'estimate.rejected' END, 'booking_estimates', e.id,
    jsonb_build_object('booking_id', b.id, 'total', e.total_amount, 'on_behalf', NOT v_res, 'note', v_note));
END $$;
REVOKE ALL ON FUNCTION public.decide_estimate(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_estimate(uuid, boolean, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Payments (manual collection by the office)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_amount_payable(p_booking_id uuid, p_amount numeric, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  p public.payments%ROWTYPE;
  v_old numeric;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT public.has_permission(b.society_id, 'payments.record') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason for changing the amount.' USING ERRCODE = 'P0001'; END IF;
  IF p_amount IS NULL OR p_amount < 0 OR p_amount > 10000000 THEN RAISE EXCEPTION 'Enter a valid amount.' USING ERRCODE = 'P0001'; END IF;
  p := public.tt_sync_payment(b.id);
  IF p_amount < p.amount_paid THEN
    RAISE EXCEPTION 'The amount cannot be less than what has already been collected (₹%). Refund first.', p.amount_paid USING ERRCODE = 'P0001';
  END IF;
  v_old := p.amount_payable;
  p.amount_payable := round(p_amount, 2);
  p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_payable = p.amount_payable, payable_overridden = true, status = p.status,
    notes = trim(p_reason), updated_at = now(), updated_by = auth.uid() WHERE id = p.id;
  PERFORM public.tt_audit(b.society_id, 'payment.payable_changed', 'payments', p.id,
    jsonb_build_object('booking_id', b.id, 'from', v_old, 'to', p.amount_payable, 'reason', trim(p_reason)));
END $$;
REVOKE ALL ON FUNCTION public.set_amount_payable(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_amount_payable(uuid, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_payment(
  p_booking_id uuid, p_amount numeric, p_method public.payment_method, p_reference text DEFAULT NULL,
  p_paid_at timestamptz DEFAULT NULL, p_notes text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  p public.payments%ROWTYPE;
  v_tx uuid;
  v_rc uuid;
  v_no text;
  v_ref text := nullif(trim(coalesce(p_reference, '')), '');
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT public.has_permission(b.society_id, 'payments.record') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_method = 'gateway' THEN
    RAISE EXCEPTION 'Online payments are not enabled. Record the method the resident actually used.' USING ERRCODE = 'P0001';
  END IF;
  IF b.status = 'cancelled' THEN RAISE EXCEPTION 'This booking is cancelled.' USING ERRCODE = 'P0001'; END IF;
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
  IF v_ref IS NOT NULL AND EXISTS (SELECT 1 FROM public.payment_transactions WHERE society_id = b.society_id AND method = p_method
      AND reference = v_ref AND status = 'succeeded') THEN
    RAISE EXCEPTION 'A payment with this reference is already recorded.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.payment_transactions(society_id, payment_id, amount, method, status, reference, paid_at, notes, recorded_by)
  VALUES (b.society_id, p.id, round(p_amount, 2), p_method, 'succeeded', v_ref, coalesce(p_paid_at, now()), nullif(trim(coalesce(p_notes, '')), ''), auth.uid())
  RETURNING id INTO v_tx;
  p.amount_paid := p.amount_paid + round(p_amount, 2);
  p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_paid = p.amount_paid, status = p.status, updated_at = now(), updated_by = auth.uid() WHERE id = p.id;

  v_no := public.tt_next_reference(b.society_id, 'receipt', 'RCT');
  INSERT INTO public.payment_receipts(society_id, payment_id, transaction_id, receipt_number) VALUES (b.society_id, p.id, v_tx, v_no)
  RETURNING id INTO v_rc;

  PERFORM public.tt_notify_booking(b.id, 'payment.recorded', b.reference || ': payment received',
    'Received ₹' || to_char(round(p_amount, 2), 'FM9999999990.00') || '. Receipt ' || v_no || '.', true, false, false);
  PERFORM public.tt_audit(b.society_id, 'payment.recorded', 'payment_transactions', v_tx,
    jsonb_build_object('booking_id', b.id, 'amount', round(p_amount, 2), 'method', p_method, 'reference', v_ref, 'receipt', v_no));
  RETURN jsonb_build_object('receipt_id', v_rc, 'receipt_number', v_no, 'status', p.status);
END $$;
REVOKE ALL ON FUNCTION public.record_payment(uuid, numeric, public.payment_method, text, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_payment(uuid, numeric, public.payment_method, text, timestamptz, text) TO authenticated;

-- Reverses a mistaken entry. The receipt stays (numbers are never reused) but
-- shows as void.
CREATE OR REPLACE FUNCTION public.void_payment(p_transaction_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t public.payment_transactions%ROWTYPE;
  p public.payments%ROWTYPE;
BEGIN
  SELECT * INTO t FROM public.payment_transactions WHERE id = p_transaction_id FOR UPDATE;
  IF NOT FOUND OR NOT public.has_permission(t.society_id, 'payments.refund') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF t.status <> 'succeeded' THEN RAISE EXCEPTION 'This entry is already void.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason for voiding.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM public.payments WHERE id = t.payment_id FOR UPDATE;
  IF p.amount_paid < t.amount THEN
    RAISE EXCEPTION 'Part of this payment was refunded; it cannot be voided.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.payment_transactions SET status = 'voided', notes = concat_ws(' | ', notes, 'Voided: ' || trim(p_reason)) WHERE id = t.id;
  p.amount_paid := p.amount_paid - t.amount;
  p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_paid = p.amount_paid, status = p.status, updated_at = now(), updated_by = auth.uid() WHERE id = p.id;
  PERFORM public.tt_audit(t.society_id, 'payment.voided', 'payment_transactions', t.id,
    jsonb_build_object('booking_id', p.booking_id, 'amount', t.amount, 'reason', trim(p_reason)));
END $$;
REVOKE ALL ON FUNCTION public.void_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_payment(uuid, text) TO authenticated;

-- Money returned to the resident (recorded once actually paid back). Reduces
-- both what was collected and what is owed.
CREATE OR REPLACE FUNCTION public.record_refund(p_booking_id uuid, p_amount numeric, p_reason text, p_reference text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.bookings%ROWTYPE;
  p public.payments%ROWTYPE;
  v_id uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT public.has_permission(b.society_id, 'payments.refund') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF length(trim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Give a reason for the refund.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM public.payments WHERE booking_id = b.id FOR UPDATE;
  IF NOT FOUND OR p.amount_paid <= 0 THEN RAISE EXCEPTION 'Nothing has been collected for this booking.' USING ERRCODE = 'P0001'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR round(p_amount, 2) > p.amount_paid THEN
    RAISE EXCEPTION 'Refund must be more than 0 and at most ₹%.', p.amount_paid USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.refunds(society_id, payment_id, amount, reason, status, reference, processed_at, created_by)
  VALUES (b.society_id, p.id, round(p_amount, 2), trim(p_reason), 'processed', nullif(trim(coalesce(p_reference, '')), ''), now(), auth.uid())
  RETURNING id INTO v_id;
  -- Money handed back is no longer owed: the payable drops by the same amount,
  -- so a refund never re-opens a balance.
  p.amount_paid := p.amount_paid - round(p_amount, 2);
  p.amount_refunded := p.amount_refunded + round(p_amount, 2);
  p.amount_payable := p.amount_payable - round(p_amount, 2);
  p.status := public.tt_payment_status(p);
  UPDATE public.payments SET amount_paid = p.amount_paid, amount_refunded = p.amount_refunded, amount_payable = p.amount_payable,
    payable_overridden = true, status = p.status, updated_at = now(), updated_by = auth.uid() WHERE id = p.id;
  PERFORM public.tt_notify_booking(b.id, 'payment.refunded', b.reference || ': refund processed',
    'Refunded ₹' || to_char(round(p_amount, 2), 'FM9999999990.00') || ': ' || trim(p_reason), true, false, false);
  PERFORM public.tt_audit(b.society_id, 'payment.refunded', 'refunds', v_id,
    jsonb_build_object('booking_id', b.id, 'amount', round(p_amount, 2), 'reason', trim(p_reason)));
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_refund(uuid, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_refund(uuid, numeric, text, text) TO authenticated;

-- Everything a printable receipt needs, for whoever may see that payment.
CREATE OR REPLACE FUNCTION public.receipt_details(p_receipt_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb; v_sid uuid; v_booking uuid;
BEGIN
  SELECT rc.society_id, p.booking_id INTO v_sid, v_booking
  FROM public.payment_receipts rc JOIN public.payments p ON p.id = rc.payment_id WHERE rc.id = p_receipt_id;
  IF v_sid IS NULL OR NOT (public.has_permission(v_sid, 'payments.view') OR public.is_booking_resident(v_booking)) THEN
    RETURN NULL;
  END IF;
  SELECT jsonb_build_object(
    'receipt_number', rc.receipt_number, 'issued_at', rc.issued_at,
    'amount', t.amount, 'method', t.method, 'reference', t.reference, 'paid_at', t.paid_at, 'void', t.status <> 'succeeded',
    'society', jsonb_build_object('name', s.name, 'address', concat_ws(', ', s.address_line, s.city, s.state, s.pincode),
                                  'email', s.contact_email, 'phone', s.contact_phone, 'timezone', s.timezone),
    'booking', jsonb_build_object('reference', b.reference, 'service', c.name, 'issue', sc.name,
                                  'flat', bl.name || ' · ' || a.number, 'completed_at', b.completed_at),
    'resident', (SELECT ar.full_name FROM public.apartment_residents ar WHERE ar.member_id = b.resident_member_id AND ar.apartment_id = b.apartment_id
                 ORDER BY (ar.status = 'active') DESC LIMIT 1),
    'payable', p.amount_payable, 'paid_total', p.amount_paid, 'balance', p.amount_payable - p.amount_paid
  ) INTO r
  FROM public.payment_receipts rc
  JOIN public.payment_transactions t ON t.id = rc.transaction_id
  JOIN public.payments p ON p.id = rc.payment_id
  JOIN public.bookings b ON b.id = p.booking_id
  JOIN public.societies s ON s.id = b.society_id
  JOIN public.service_categories c ON c.id = b.category_id
  LEFT JOIN public.service_subcategories sc ON sc.id = b.subcategory_id
  JOIN public.apartments a ON a.id = b.apartment_id
  JOIN public.buildings bl ON bl.id = a.building_id
  WHERE rc.id = p_receipt_id;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.receipt_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receipt_details(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Reviews
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_review(p_booking_id uuid, p_rating integer, p_comment text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE; v_id uuid; u uuid;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR NOT public.is_booking_resident(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF b.status <> 'closed' THEN RAISE EXCEPTION 'You can rate the service once the request is closed.' USING ERRCODE = 'P0001'; END IF;
  IF p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Choose 1 to 5 stars.' USING ERRCODE = 'P0001'; END IF;
  IF length(coalesce(p_comment, '')) > 1000 THEN RAISE EXCEPTION 'Keep the comment under 1000 characters.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.reviews(society_id, booking_id, technician_id, rating, comment, created_by)
  VALUES (b.society_id, b.id, b.technician_id, p_rating, nullif(trim(coalesce(p_comment, '')), ''), auth.uid())
  ON CONFLICT (booking_id) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'This request has already been rated.' USING ERRCODE = 'P0001'; END IF;
  IF p_rating <= 2 THEN
    FOR u IN SELECT public.tt_users_with_permission(b.society_id, 'complaints.view') LOOP
      PERFORM public.tt_notify(b.society_id, u, 'review.low', b.reference || ': ' || p_rating || '-star rating',
        coalesce(nullif(trim(p_comment), ''), 'A resident left a low rating.'), '/admin/bookings/' || b.id, 'bookings', b.id, 'review:' || b.id);
    END LOOP;
  END IF;
  PERFORM public.tt_audit(b.society_id, 'review.submitted', 'reviews', v_id, jsonb_build_object('booking_id', b.id, 'rating', p_rating));
END $$;
REVOKE ALL ON FUNCTION public.submit_review(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_review(uuid, integer, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Complaints
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_notify_complaint(p_complaint_id uuid, p_event text, p_title text, p_body text, p_resident boolean, p_staff boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.complaints%ROWTYPE; u uuid;
  v_key text := p_event || ':' || p_complaint_id::text || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS');
BEGIN
  SELECT * INTO c FROM public.complaints WHERE id = p_complaint_id;
  IF p_resident THEN
    SELECT m.user_id INTO u FROM public.society_members m WHERE m.id = c.raised_by_member_id AND m.status = 'active';
    PERFORM public.tt_notify(c.society_id, u, p_event, p_title, p_body, '/app/complaints/' || c.id, 'complaints', c.id, v_key);
  END IF;
  IF p_staff THEN
    FOR u IN SELECT public.tt_users_with_permission(c.society_id, 'complaints.view') LOOP
      PERFORM public.tt_notify(c.society_id, u, p_event, p_title, p_body, '/admin/complaints/' || c.id, 'complaints', c.id, v_key);
    END LOOP;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.tt_notify_complaint(uuid, text, text, text, boolean, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.raise_complaint(
  p_society_id uuid, p_booking_id uuid, p_subject text, p_description text, p_wants_revisit boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_member uuid := public.current_member_id(p_society_id);
  b public.bookings%ROWTYPE;
  v_ref text;
  c public.complaints%ROWTYPE;
BEGIN
  IF v_member IS NULL OR NOT public.has_permission(p_society_id, 'bookings.create') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_booking_id IS NOT NULL THEN
    SELECT * INTO b FROM public.bookings WHERE id = p_booking_id AND society_id = p_society_id;
    IF NOT FOUND OR NOT public.is_booking_resident(b.id) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
    IF EXISTS (SELECT 1 FROM public.complaints WHERE booking_id = b.id AND status IN ('open', 'in_review', 'escalated')) THEN
      RAISE EXCEPTION 'There is already an open complaint for this request.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF length(trim(coalesce(p_subject, ''))) NOT BETWEEN 3 AND 160 THEN RAISE EXCEPTION 'Add a short subject.' USING ERRCODE = 'P0001'; END IF;
  IF length(trim(coalesce(p_description, ''))) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Describe the problem.' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM public.complaints WHERE raised_by_member_id = v_member AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Too many complaints today. Please contact the society office.' USING ERRCODE = 'P0001';
  END IF;

  v_ref := public.tt_next_reference(p_society_id, 'complaint', 'CMP');
  INSERT INTO public.complaints(society_id, reference, booking_id, raised_by_member_id, technician_id, category_id,
    subject, description, wants_revisit, created_by)
  VALUES (p_society_id, v_ref, b.id, v_member, b.technician_id, b.category_id, trim(p_subject), trim(p_description),
    coalesce(p_wants_revisit, false) AND b.id IS NOT NULL, auth.uid())
  RETURNING * INTO c;
  INSERT INTO public.complaint_history(society_id, complaint_id, from_status, to_status, note, actor_id)
  VALUES (p_society_id, c.id, NULL, 'open', 'Complaint raised', auth.uid());
  PERFORM public.tt_notify_complaint(c.id, 'complaint.raised', 'New complaint ' || v_ref, trim(p_subject), false, true);
  PERFORM public.tt_audit(p_society_id, 'complaint.raised', 'complaints', c.id, jsonb_build_object('reference', v_ref, 'booking_id', b.id));
  RETURN jsonb_build_object('id', c.id, 'reference', v_ref);
END $$;
REVOKE ALL ON FUNCTION public.raise_complaint(uuid, uuid, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.raise_complaint(uuid, uuid, text, text, boolean) TO authenticated;

-- Office moves a complaint along; the resident may reopen a resolved/rejected one.
--   open -> in_review | escalated | resolved | rejected       office
--   in_review -> escalated | resolved | rejected              office
--   escalated -> in_review | resolved | rejected              office
--   resolved | rejected -> open                               resident (within 14 days), office
-- p_internal hides the note from the resident (office only).
CREATE OR REPLACE FUNCTION public.update_complaint(p_complaint_id uuid, p_to public.complaint_status, p_note text, p_internal boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c public.complaints%ROWTYPE;
  v_office boolean;
  v_owner boolean;
  v_ok boolean;
  v_from public.complaint_status;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
BEGIN
  SELECT * INTO c FROM public.complaints WHERE id = p_complaint_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_office := public.has_permission(c.society_id, 'complaints.manage');
  v_owner := c.raised_by_member_id = public.current_member_id(c.society_id);
  IF NOT (v_office OR v_owner) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_from := c.status;

  IF p_to = v_from THEN
    -- A comment without a status change.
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
      ELSE false
    END;
    IF NOT v_ok THEN RAISE EXCEPTION 'This complaint cannot move from % to %.', v_from, p_to USING ERRCODE = 'P0001'; END IF;
    IF p_to IN ('resolved', 'rejected') AND (v_note IS NULL OR length(v_note) < 3) THEN
      RAISE EXCEPTION 'Explain the outcome for the resident.' USING ERRCODE = 'P0001';
    END IF;
    IF p_to = 'open' AND (v_note IS NULL OR length(v_note) < 3) THEN
      RAISE EXCEPTION 'Say why the complaint is being reopened.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF p_internal AND NOT v_office THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_internal AND p_to IN ('resolved', 'rejected') AND p_to <> v_from THEN
    RAISE EXCEPTION 'The outcome must be visible to the resident.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.complaints SET
    status = p_to,
    resolution = CASE WHEN p_to IN ('resolved', 'rejected') AND p_to <> v_from THEN v_note WHEN p_to = 'open' THEN NULL ELSE resolution END,
    resolved_at = CASE WHEN p_to IN ('resolved', 'rejected') AND p_to <> v_from THEN now() WHEN p_to = 'open' THEN NULL ELSE resolved_at END,
    updated_at = now(), updated_by = auth.uid()
  WHERE id = c.id;
  INSERT INTO public.complaint_history(society_id, complaint_id, from_status, to_status, note, resident_visible, actor_id)
  VALUES (c.society_id, c.id, v_from, p_to, v_note, NOT coalesce(p_internal, false), auth.uid());

  IF NOT coalesce(p_internal, false) THEN
    PERFORM public.tt_notify_complaint(c.id, 'complaint.' || p_to::text,
      c.reference || CASE WHEN p_to = v_from THEN ': new comment' ELSE ': ' || replace(p_to::text, '_', ' ') END,
      coalesce(v_note, 'Status updated.'), v_office, v_owner);
  END IF;
  PERFORM public.tt_audit(c.society_id, 'complaint.updated', 'complaints', c.id,
    jsonb_build_object('from', v_from, 'to', p_to, 'internal', coalesce(p_internal, false)));
END $$;
REVOKE ALL ON FUNCTION public.update_complaint(uuid, public.complaint_status, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_complaint(uuid, public.complaint_status, text, boolean) TO authenticated;

-- Free follow-up visit for a complaint about a booking.
CREATE OR REPLACE FUNCTION public.create_revisit(p_complaint_id uuid, p_date date, p_slot time)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c public.complaints%ROWTYPE;
  o public.bookings%ROWTYPE;
  r jsonb;
  v_new uuid;
BEGIN
  SELECT * INTO c FROM public.complaints WHERE id = p_complaint_id FOR UPDATE;
  IF NOT FOUND OR NOT public.has_permission(c.society_id, 'complaints.manage')
     OR NOT public.has_permission(c.society_id, 'bookings.create_for_others') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF c.booking_id IS NULL THEN RAISE EXCEPTION 'This complaint is not about a booking.' USING ERRCODE = 'P0001'; END IF;
  IF c.revisit_booking_id IS NOT NULL THEN RAISE EXCEPTION 'A revisit is already booked.' USING ERRCODE = 'P0001'; END IF;
  IF c.status NOT IN ('open', 'in_review', 'escalated') THEN RAISE EXCEPTION 'The complaint is closed.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO o FROM public.bookings WHERE id = c.booking_id;

  r := public.create_booking(c.society_id, o.apartment_id, o.category_id, o.subcategory_id,
         'Revisit for complaint ' || c.reference || ' (' || o.reference || '): ' || left(c.description, 1900),
         'normal', p_date, p_slot, o.resident_member_id);
  v_new := (r->>'id')::uuid;
  UPDATE public.bookings SET revisit_of = o.id, pricing_type = 'free', base_amount = 0 WHERE id = v_new;
  UPDATE public.complaints SET revisit_booking_id = v_new,
    status = CASE WHEN status = 'open' THEN 'in_review'::public.complaint_status ELSE status END,
    updated_at = now(), updated_by = auth.uid() WHERE id = c.id;
  INSERT INTO public.complaint_history(society_id, complaint_id, from_status, to_status, note, actor_id)
  VALUES (c.society_id, c.id, c.status, CASE WHEN c.status = 'open' THEN 'in_review'::public.complaint_status ELSE c.status END,
    'Free revisit booked: ' || (r->>'reference'), auth.uid());
  PERFORM public.tt_notify_complaint(c.id, 'complaint.revisit', c.reference || ': revisit booked',
    'A free revisit has been booked (' || (r->>'reference') || ').', true, false);
  PERFORM public.tt_audit(c.society_id, 'complaint.revisit_booked', 'complaints', c.id, jsonb_build_object('booking_id', v_new));
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.create_revisit(uuid, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_revisit(uuid, date, time) TO authenticated;
