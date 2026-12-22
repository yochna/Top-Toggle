-- Platform share owed by Pros: when it arises, how it blocks, how it clears.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set cus '''80000000-0000-0000-0000-000000000001'''
\set prou '''80000000-0000-0000-0000-000000000002'''
\set pru2 '''80000000-0000-0000-0000-000000000003'''
\set adm '''10000000-0000-0000-0000-000000000001'''
INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (:cus, 'dc@tt.test', now()), (:prou, 'dp@tt.test', now()), (:pru2, 'dp2@tt.test', now());
INSERT INTO public.service_areas(pincode, area_name, city) VALUES ('411058', 'Dues', 'Pune') ON CONFLICT DO NOTHING;
SELECT id AS cat FROM public.service_categories WHERE slug = 'pest-control' \gset
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 5) AS d \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.save_pro_profile('Due Pro', '+919860000001', NULL, 3, ARRAY[:'cat']::uuid[], 'Dues', '411058', 18.59, 73.73, 10, NULL, 'due@upi') AS p \gset
SELECT set_config('request.jwt.claim.sub', :pru2, false);
SELECT public.save_pro_profile('Other Pro', '+919860000002', NULL, 3, ARRAY[:'cat']::uuid[], 'Dues', '411058', 18.59, 73.73, 10, NULL, 'other@upi') AS p2 \gset
RESET ROLE;
UPDATE public.pros SET status = 'approved', approved_by = :adm, availability = 'available' WHERE id IN (:'p', :'p2');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.save_address(NULL, 'Home', 'Dee', '+919860000009', '7 Due St', NULL, NULL, 'Dues', 'Pune', 'MH', '411058', 18.59, 73.73, 'gps') AS a \gset
SELECT public.create_booking(:'a', :'cat', NULL, 'Ants number one', 'normal', :'d', '08:00', NULL, 50)->>'id' AS b0 \gset
SELECT public.create_booking(:'a', :'cat', NULL, 'Ants number two', 'normal', :'d', '10:00', NULL, 50)->>'id' AS b1 \gset
SELECT public.create_booking(:'a', :'cat', NULL, 'Ants number three', 'normal', :'d', '12:00', NULL, 50)->>'id' AS b2 \gset
SELECT public.create_booking(:'a', :'cat', NULL, 'Ants number four', 'normal', :'d', '14:00', NULL, 50)->>'id' AS b3 \gset
RESET ROLE;
-- One visit: claim, arrive, customer confirms, visit charge recorded.
CREATE FUNCTION public.t_visit(b uuid, cus uuid, pro uuid, ref text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pro::text, false);
  PERFORM public.claim_booking(b); PERFORM public.mark_arrived(b);
  PERFORM set_config('request.jwt.claim.sub', cus::text, false);
  PERFORM public.confirm_visit(b);
  PERFORM set_config('request.jwt.claim.sub', pro::text, false);
  PERFORM public.record_payment(b, 50, CASE WHEN ref IS NULL THEN 'cash' ELSE 'upi' END::public.payment_method, ref);
END $$;
GRANT EXECUTE ON FUNCTION public.t_visit(uuid, uuid, uuid, text) TO authenticated;
SET ROLE authenticated;

-- No business UPI ID yet: nobody owes anything and nobody is blocked.
SELECT public.t_visit(:'b0', :cus, :prou, NULL);
SELECT public.t_assert((public.my_platform_dues()->>'to_pay')::numeric = 0 AND NOT (public.my_platform_dues()->>'blocked')::boolean, 'no dues before the business UPI ID is set');
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.t_expect('UPDATE public.app_settings SET business_upi_id = ''not a upi''', '23514', 'bad business UPI ID');
UPDATE public.app_settings SET business_upi_id = 'tapandtoggle@okbank' WHERE id;
SELECT public.t_expect('UPDATE public.app_settings SET dues_from = NULL WHERE id', '42501', 'staff change the start date');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_assert(NOT (public.my_platform_dues()->>'blocked')::boolean, 'visits before that are not billed');

-- Payee: right person, right amount, right time.
SELECT public.claim_booking(:'b1');
SELECT public.mark_arrived(:'b1');
SELECT public.t_assert(public.booking_payee(:'b1') IS NULL, 'nothing to pay before arrival is confirmed');
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.confirm_visit(:'b1');
SELECT public.t_assert(public.booking_payee(:'b1') @> '{"kind":"visit","upi_id":"due@upi"}' AND (public.booking_payee(:'b1')->>'amount')::numeric = 50, 'customer pays 50 to the Pro');
SELECT set_config('request.jwt.claim.sub', :pru2, false);
SELECT public.t_assert(public.booking_payee(:'b1') IS NULL, 'another Pro cannot read the payee');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_assert(NOT (public.my_platform_dues()->>'blocked')::boolean, 'no due before the money is collected');
SELECT public.record_payment(:'b1', 50, 'upi', '900000000001');
SELECT public.t_assert(public.booking_payee(:'b1') IS NULL, 'visit charge settled');
SELECT public.t_assert((public.my_platform_dues()->>'to_pay')::numeric = 20 AND (public.my_platform_dues()->>'blocked')::boolean, 'Pro owes 20 and is blocked');

-- Blocked from new jobs, free to finish the current one.
SELECT public.t_expect(format('SELECT public.claim_booking(%L)', :'b2'), 'P0001', 'claim with a due');
SELECT public.transition_booking(:'b1', 'in_progress');
SELECT public.t_expect('SELECT public.pay_platform_due(''12345'')', 'P0001', 'short reference');
SELECT public.t_expect('SELECT public.pay_platform_due(''900000000001'')', 'P0001', 'customer''s reference reused');
SELECT public.t_expect('INSERT INTO public.pro_due_payments(pro_id, amount_paise, method, status, decided_at) SELECT id, 2000, ''cash'', ''received'', now() FROM public.pros LIMIT 1', '42501', 'pro writes their own settlement');
SELECT public.t_expect(format('SELECT public.record_due_cash(%L, 20)', :'p'), '42501', 'pro records cash');
SELECT public.t_expect('SELECT public.platform_dues()', '42501', 'pro reads everyone''s dues');
SELECT public.t_assert((public.pay_platform_due('8000 0000 0001')->>'unlocked')::boolean, 'a reference unlocks at once');
SELECT public.t_expect('SELECT public.pay_platform_due(''800000000002'')', 'P0001', 'paying twice');
SELECT public.t_assert((SELECT count(*) FROM public.pro_due_payments) = 0, 'pro cannot read the raw table');
SELECT id AS dp FROM jsonb_to_recordset(public.my_platform_dues()->'payments') AS x(id uuid) \gset
SELECT public.t_expect(format('SELECT public.review_due_payment(%L, true)', :'dp'), '42501', 'pro approves own payment');

-- Not received: blocked again, and the next reference waits for staff.
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.review_due_payment(:'dp', false);
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_expect(format('SELECT public.claim_booking(%L)', :'b2'), 'P0001', 'claim after a rejected payment');
SELECT public.t_expect('SELECT public.pay_platform_due(''800000000001'')', 'P0001', 'rejected reference reused');
SELECT public.t_assert(NOT (public.pay_platform_due('800000000003')->>'unlocked')::boolean, 'no instant unlock after a rejected payment');
SELECT id AS dp2 FROM jsonb_to_recordset(public.my_platform_dues()->'payments') AS x(id uuid, status text) WHERE status = 'submitted' \gset
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.review_due_payment(:'dp2', true);
SELECT public.t_assert((SELECT (x->>'owed')::numeric = 0 AND (x->>'received')::numeric = 20 FROM jsonb_array_elements(public.platform_dues(:'p')) x), 'staff see it settled');
SELECT public.t_expect(format('SELECT public.record_due_cash(%L, 200.01)', :'p'), 'P0001', 'cash above what is owed plus one advance');

-- Cash to the office clears a due; refunding the visit gives the share back.
SELECT public.t_visit(:'b2', :cus, :prou, NULL);
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.record_due_cash(:'p', 20);
SELECT id AS f2 FROM public.visit_fees WHERE booking_id = :'b2' \gset
SELECT public.resolve_visit_fee(:'f2', 'refund', 'Wrong trade was sent');
SELECT public.t_visit(:'b3', :cus, :prou, NULL);
SELECT public.t_assert((public.my_platform_dues()->>'to_pay')::numeric = 0 AND NOT (public.my_platform_dues()->>'blocked')::boolean, 'credit covers the next visit');

-- Money the office took itself is not owed by the Pro.
RESET ROLE;
SELECT public.t_expect('UPDATE public.payment_transactions SET amount = 1', '42501', 'even the table owner edits a payment');
SET session_replication_role = replica; -- fixture only: pretend the office had recorded it
UPDATE public.payment_transactions SET recorded_by_pro = false WHERE payment_id = (SELECT id FROM public.payments WHERE booking_id = :'b3');
RESET session_replication_role;
SELECT public.t_assert((SELECT share FROM public.tt_pro_due(:'p')) = 2000, 'office-collected visit is not a due');
UPDATE public.app_settings SET business_upi_id = NULL;

-- Paying ahead: one payment covers ten visits, and what is unused goes back.
UPDATE public.app_settings SET business_upi_id = 'tapandtoggle@okbank' WHERE id;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.create_booking(:'a', :'cat', NULL, 'Ants number five', 'normal', :'d'::date + 1, '08:00', NULL, 50)->>'id' AS b4 \gset
SELECT public.create_booking(:'a', :'cat', NULL, 'Ants number six', 'normal', :'d'::date + 1, '10:00', NULL, 50)->>'id' AS b5 \gset
SELECT public.t_expect('SELECT public.pay_platform_ahead(''700000000009'')', '42501', 'customer pays ahead');
SELECT public.t_visit(:'b4', :cus, :pru2, NULL);
SELECT public.t_assert((public.my_platform_dues()->>'to_pay')::numeric = 20 AND (public.my_platform_dues()->>'advance')::numeric = 200, 'pay 20 or 200');
SELECT public.t_expect('SELECT public.tt_submit_due(''700000000001'', true)', '42501', 'internal function');
SELECT public.t_assert((public.pay_platform_ahead('700000000001')->>'unlocked')::boolean, 'paying ahead unlocks');
SELECT public.t_assert((public.my_platform_dues()->>'balance')::numeric = 0 AND (public.my_platform_dues()->>'checking')::numeric = 200, 'unchecked money is not a balance');
SELECT public.t_visit(:'b5', :cus, :pru2, NULL);
SELECT public.t_assert((public.my_platform_dues()->>'to_pay')::numeric = 0 AND NOT (public.my_platform_dues()->>'blocked')::boolean, 'the next visit is covered');
SELECT public.t_expect(format('SELECT public.refund_due_balance(%L)', :'p2'), '42501', 'pro refunds themselves');
SELECT id AS dp3 FROM jsonb_to_recordset(public.my_platform_dues()->'payments') AS x(id uuid) \gset
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.t_expect(format('SELECT public.refund_due_balance(%L)', :'p2'), 'P0001', 'refund before the money is confirmed');
SELECT public.review_due_payment(:'dp3', false);
SELECT set_config('request.jwt.claim.sub', :pru2, false);
SELECT public.t_assert((public.my_platform_dues()->>'to_pay')::numeric = 40 AND (public.my_platform_dues()->>'blocked')::boolean, 'a fake advance leaves every visit owed');
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.review_due_payment(:'dp3', true);
SELECT public.t_assert((SELECT (x->>'balance')::numeric = 160 FROM jsonb_array_elements(public.platform_dues(:'p2')) x), 'staff see 160 unused');
SELECT set_config('request.jwt.claim.sub', :pru2, false);
SELECT public.t_assert((public.my_platform_dues()->>'balance')::numeric = 160 AND (public.my_platform_dues()->>'covers')::numeric = 8, 'Pro sees 160 left, for 8 visits');
SELECT public.pay_platform_ahead('700000000002');
SELECT public.t_expect('SELECT public.pay_platform_ahead(''700000000003'')', 'P0001', 'piling up advances');
SELECT id AS dp4 FROM jsonb_to_recordset(public.my_platform_dues()->'payments') AS x(id uuid, status text) WHERE status = 'submitted' \gset
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.review_due_payment(:'dp4', false);
SELECT public.t_expect(format('SELECT public.refund_due_balance(%L, ''12'')', :'p2'), 'P0001', 'refund with a bad reference');
SELECT public.t_assert(public.refund_due_balance(:'p2', '700000000004') = 160, 'unused money returned');
SELECT public.t_expect(format('SELECT public.refund_due_balance(%L)', :'p2'), 'P0001', 'refunding twice');
SELECT id AS rf FROM public.pro_due_payments WHERE kind = 'refund' \gset
SELECT public.t_expect(format('SELECT public.review_due_payment(%L, false)', :'rf'), 'P0001', 'undoing a refund');
SELECT set_config('request.jwt.claim.sub', :pru2, false);
SELECT public.t_assert((public.my_platform_dues()->>'balance')::numeric = 0 AND (public.my_platform_dues()->>'to_pay')::numeric = 0, 'nothing left, nothing owed');
RESET ROLE;
UPDATE public.app_settings SET business_upi_id = NULL;
DROP FUNCTION public.t_visit(uuid, uuid, uuid, text);
\echo '  dues: ok'
