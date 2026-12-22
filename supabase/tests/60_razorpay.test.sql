-- Gateway: server-worked amounts, idempotent capture, mismatches, refunds.
-- Continues with the ₹350 job from 50_visit_charge.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set cus '''50000000-0000-0000-0000-000000000001'''
\set oth '''10000000-0000-0000-0000-000000000003'''
\set adm '''10000000-0000-0000-0000-000000000001'''
SELECT b.id AS b FROM public.bookings b JOIN public.payments p ON p.booking_id = b.id WHERE b.customer_id = :cus AND p.amount_payable = 350 \gset
SET ROLE authenticated;
-- Staff void the visit charge recorded at the door, so the whole ₹350 is due.
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.void_payment(t.id, 'Entered by mistake') FROM public.payment_transactions t JOIN public.payments p ON p.id = t.payment_id WHERE p.booking_id = :'b';
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.t_expect(format('SELECT public.tt_gateway_prepare_order(%L, %L, ''test'')', :cus, :'b'), '42501', 'customer calls server function');
SELECT public.t_expect('SELECT public.tt_gateway_capture(''order_1'', ''pay_1'', 35000, ''INR'', ''upi'', ''test'', ''x'')', '42501', 'customer marks self paid');
RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SET ROLE service_role;
SELECT public.t_expect(format('SELECT public.tt_gateway_prepare_order(%L, %L, ''test'')', :oth, :'b'), '42501', 'order for another customer');
SELECT public.tt_gateway_prepare_order(:cus, :'b', 'test') AS o \gset
SELECT public.t_assert((:'o'::jsonb->>'amount_paise')::int = 35000, 'amount from the balance');
SELECT public.t_expect(format('SELECT public.tt_gateway_prepare_order(%L, %L, ''test'')', :cus, :'b'), 'P0001', 'double click');
SELECT public.tt_gateway_attach_order((:'o'::jsonb->>'id')::uuid, 'order_A');
SELECT public.t_assert(public.tt_gateway_prepare_order(:cus, :'b', 'test')->>'gateway_order_id' = 'order_A', 'open order is reused');
SELECT public.tt_gateway_fail('order_A', 'pay_F', 35000, 'card', 'Card declined', 'webhook');
SELECT public.t_expect('SELECT public.tt_gateway_capture(''order_A'', ''pay_1'', 100, ''INR'', ''upi'', ''test'', ''webhook'')', '22023', 'amount mismatch');
SELECT public.t_expect('SELECT public.tt_gateway_capture(''order_A'', ''pay_1'', 35000, ''USD'', ''upi'', ''test'', ''webhook'')', '22023', 'currency mismatch');
SELECT public.t_expect('SELECT public.tt_gateway_capture(''order_A'', ''pay_1'', 35000, ''INR'', ''upi'', ''live'', ''webhook'')', '22023', 'mode mismatch');
SELECT public.t_expect('SELECT public.tt_gateway_capture(''order_Z'', ''pay_1'', 35000, ''INR'', ''upi'', ''test'', ''webhook'')', 'P0002', 'unknown order');
SELECT public.t_assert((SELECT amount_paid FROM public.payments WHERE booking_id = :'b') = 0, 'nothing paid by bad calls');
SELECT public.t_assert(NOT (public.tt_gateway_capture('order_A', 'pay_1', 35000, 'INR', 'upi', 'test', 'checkout')->>'repeat')::boolean, 'captured');
SELECT public.t_assert((public.tt_gateway_capture('order_A', 'pay_1', 35000, 'INR', 'upi', 'test', 'webhook')->>'repeat')::boolean, 'second callback changes nothing');
SELECT public.tt_gateway_fail('order_A', 'pay_1', 35000, 'upi', 'late failure', 'webhook');
SELECT public.t_assert((SELECT status = 'paid' AND amount_paid = 350 FROM public.payments WHERE booking_id = :'b'), 'paid once');
SELECT public.t_assert((SELECT count(*) FROM public.payment_transactions WHERE reference = 'pay_1') = 1 AND (SELECT count(*) FROM public.payment_receipts r JOIN public.payment_transactions t ON t.id = r.transaction_id WHERE t.reference = 'pay_1') = 1, 'one transaction, one receipt');
SELECT public.t_expect(format('SELECT public.tt_gateway_prepare_order(%L, %L, ''test'')', :cus, :'b'), 'P0001', 'nothing due');
SELECT id AS tx FROM public.payment_transactions WHERE reference = 'pay_1' \gset

-- Webhook inbox.
SELECT public.t_assert(public.tt_gateway_event_begin('evt_00001', 'payment.captured'), 'new event');
SELECT public.t_assert(public.tt_gateway_event_begin('evt_00001', 'payment.captured'), 'unfinished event is retried');
SELECT public.tt_gateway_event_finish('evt_00001', NULL);
SELECT public.t_assert(NOT public.tt_gateway_event_begin('evt_00001', 'payment.captured'), 'finished event is skipped');

-- Refunds.
RESET ROLE; SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.t_expect(format('SELECT public.request_gateway_refund(%L, 10, ''please'')', :'tx'), '42501', 'customer refunds self');
SELECT public.t_assert(jsonb_array_length(public.booking_online_payments(:'b')->'attempts') = 2, 'customer sees attempts');
SELECT set_config('request.jwt.claim.sub', :oth, false);
SELECT public.t_assert(public.booking_online_payments(:'b') IS NULL, 'outsider sees nothing');
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.t_expect(format('SELECT public.void_payment(%L, ''mistake'')', :'tx'), 'P0001', 'void online payment');
SELECT public.t_expect(format('SELECT public.record_refund(%L, 50, ''cash back'')', :'b'), 'P0001', 'manual refund of online money');
SELECT public.t_expect(format('SELECT public.request_gateway_refund(%L, 351, ''too much'')', :'tx'), 'P0001', 'refund above payment');
SELECT public.request_gateway_refund(:'tx', NULL, 'Visit was too short', true) AS rf \gset
SELECT public.t_assert((:'rf'::jsonb->>'amount_paise')::int = 5000, 'visit charge refund amount from server');
SELECT public.t_expect(format('SELECT public.request_gateway_refund(%L, NULL, ''again'', true)', :'tx'), 'P0001', 'visit charge refunded twice');
SELECT public.t_expect(format('SELECT public.request_gateway_refund(%L, 301, ''over remaining'')', :'tx'), 'P0001', 'reserved amount is counted');
SELECT public.t_assert((SELECT amount_refunded FROM public.payments WHERE booking_id = :'b') = 0, 'books unchanged until processed');
RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SET ROLE service_role;
SELECT public.tt_gateway_refund_result((:'rf'::jsonb->>'id')::uuid, 'rfnd_1', 'pay_1', 5000, 'pending', NULL);
SELECT public.tt_gateway_refund_result(NULL, 'rfnd_1', 'pay_1', 5000, 'processed', NULL);
SELECT public.tt_gateway_refund_result(NULL, 'rfnd_1', 'pay_1', 5000, 'processed', NULL);
SELECT public.t_assert((SELECT amount_refunded = 50 AND amount_paid = 300 AND amount_payable = 300 AND status = 'paid' FROM public.payments WHERE booking_id = :'b'), 'refund booked once');
SELECT public.t_assert((SELECT status FROM public.visit_fees WHERE booking_id = :'b') = 'refunded', 'visit fee refunded');
-- Refund made in Razorpay's dashboard.
SELECT public.tt_gateway_refund_result(NULL, 'rfnd_2', 'pay_1', 10000, 'processed', NULL);
SELECT public.t_assert((SELECT amount_refunded FROM public.payments WHERE booking_id = :'b') = 150, 'dashboard refund booked');

-- A second payment on a stale order: recorded, flagged as surplus.
RESET ROLE;
INSERT INTO public.gateway_orders(booking_id, amount_paise, mode, gateway_order_id, status) VALUES (:'b', 35000, 'test', 'order_OLD', 'abandoned');
SET ROLE service_role;
SELECT public.tt_gateway_capture('order_OLD', 'pay_2', 35000, 'INR', 'card', 'test', 'reconcile');
SELECT public.t_assert((SELECT surplus_paise FROM public.gateway_payments WHERE gateway_payment_id = 'pay_2') = 35000, 'surplus flagged');
RESET ROLE;
\echo '  razorpay: ok'
