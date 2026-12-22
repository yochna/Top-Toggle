-- ₹50 visit charge: raised on arrival only, once, split kept internal,
-- confirmation, disputes, waivers, cancellation.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set cus '''50000000-0000-0000-0000-000000000001'''
\set prou '''50000000-0000-0000-0000-000000000002'''
\set pru2 '''50000000-0000-0000-0000-000000000003'''
\set adm '''10000000-0000-0000-0000-000000000001'''
INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (:cus, 'vc@tt.test', now()), (:prou, 'vp@tt.test', now()), (:pru2, 'vp2@tt.test', now());
INSERT INTO public.service_areas(pincode, area_name, city) VALUES ('411057', 'Hinjewadi', 'Pune') ON CONFLICT DO NOTHING;
SELECT id AS pnt FROM public.service_categories WHERE slug = 'ac-service' \gset
INSERT INTO public.service_pricing(category_id, pricing_type, amount) VALUES (:'pnt', 'fixed', 300);
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 4) AS d \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.save_pro_profile('Visit Pro', '+919850000001', NULL, 3, ARRAY[:'pnt']::uuid[], 'Hinjewadi', '411057', 18.5910, 73.7380, 10, NULL, 'v@upi') AS p \gset
SELECT set_config('request.jwt.claim.sub', :pru2, false);
SELECT public.save_pro_profile('Second Pro', '+919850000002', NULL, 3, ARRAY[:'pnt']::uuid[], 'Hinjewadi', '411057', 18.5910, 73.7380, 10, NULL, 'v2@upi') AS p2 \gset
RESET ROLE;
UPDATE public.pros SET status = 'approved', approved_by = :adm, availability = 'available' WHERE id IN (:'p', :'p2');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.t_assert(public.visit_charge() = 50, 'charge is 50');
SELECT public.save_address(NULL, 'Home', 'Vee', '+919850000009', '7 Phase 1', NULL, NULL, 'Hinjewadi', 'Pune', 'MH', '411057', 18.5915, 73.7385, 'gps') AS a \gset
SELECT public.create_booking(:'a', :'pnt', NULL, 'Paint the balcony wall', 'normal', :'d', '10:00', NULL, 50)->>'id' AS b1 \gset
SELECT public.create_booking(:'a', :'pnt', NULL, 'Paint the bedroom door', 'normal', :'d', '12:00', NULL, 50)->>'id' AS b2 \gset
SELECT public.create_booking(:'a', :'pnt', NULL, 'Paint the kitchen shelf', 'normal', :'d', '14:00', NULL, 50)->>'id' AS b3 \gset

-- Cancelled before arrival: no charge.
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.claim_booking(:'b1'); SELECT public.claim_booking(:'b2'); SELECT public.claim_booking(:'b3');
SELECT public.transition_booking(:'b1', 'on_the_way');
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.transition_booking(:'b1', 'cancelled', 'Customer called to cancel');
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.visit_fees WHERE booking_id = :'b1'), 'no charge when cancelled before arrival');

-- Arrival raises one fee with the server-side split.
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.my_arrival_code(:'b2') AS code \gset
SELECT public.t_expect(format('SELECT public.mark_arrived(%L)', :'b2'), '42501', 'customer marks arrival');
SELECT set_config('request.jwt.claim.sub', :pru2, false);
SELECT public.t_expect(format('SELECT public.mark_arrived(%L)', :'b2'), '42501', 'another pro marks arrival');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_assert(public.my_arrival_code(:'b2') IS NULL, 'pro cannot read the arrival code');
SELECT public.t_expect('SELECT * FROM public.booking_arrival_codes', '42501', 'pro selects arrival codes');
SELECT public.mark_arrived(:'b2', 18.5916, 73.7386, 20) AS r \gset
SELECT public.t_assert(:'r'::jsonb->>'location_check' = 'match', 'location matches');
SELECT public.t_expect(format('SELECT public.mark_arrived(%L)', :'b2'), 'P0001', 'arrival twice');
SELECT public.t_assert((public.booking_visit_fee(:'b2')->>'my_earning')::numeric = 30, 'pro sees own earning');
SELECT public.t_assert((SELECT count(*) FROM public.visit_fees) = 0, 'pro cannot read raw fees');
SELECT public.t_assert(NOT (public.confirm_arrival_code(:'b2', CASE WHEN :'code' = '0000' THEN '1111' ELSE '0000' END)->>'ok')::boolean, 'wrong code');
RESET ROLE;
SELECT public.t_assert((SELECT attempts FROM public.booking_arrival_codes WHERE booking_id = :'b2') = 1, 'wrong code counted');
SELECT public.t_assert((SELECT (amount_paise, platform_paise, pro_paise, status) = (5000, 2000, 3000, 'claimed'::public.visit_fee_status) FROM public.visit_fees WHERE booking_id = :'b2'), '50 = 20 + 30');
SELECT public.t_assert((SELECT count(*) FROM public.visit_fee_entries) = 0 OR NOT EXISTS (SELECT 1 FROM public.visit_fee_entries e JOIN public.visit_fees f ON f.id = e.visit_fee_id WHERE f.booking_id = :'b2'), 'no earnings before confirmation');
SELECT public.t_expect(format('INSERT INTO public.visit_fees(booking_id, pro_id, amount_paise, platform_paise, pro_paise) VALUES (%L, %L, 5000, 2000, 3000)', :'b2', :'p'), '23505', 'second live fee');
SELECT public.t_expect(format('UPDATE public.visit_fees SET platform_paise = 0 WHERE booking_id = %L', :'b2'), '23514', 'split must add up');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.t_assert(NOT (public.booking_visit_fee(:'b2') ?| ARRAY['my_earning', 'platform', 'pro', 'platform_paise', 'pro_paise']), 'split hidden from customer');
SELECT public.t_assert((SELECT count(*) FROM public.visit_fees) + (SELECT count(*) FROM public.visit_fee_entries) = 0, 'customer cannot read the ledger');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_assert((public.confirm_arrival_code(:'b2', :'code')->>'ok')::boolean, 'right code confirms');
SELECT public.t_assert((public.my_visit_earnings()->>'confirmed')::numeric = 30, 'earning confirmed');
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.t_expect(format('SELECT public.confirm_visit(%L)', :'b2'), 'P0001', 'confirm twice');
SELECT public.t_expect(format('SELECT public.dispute_visit(%L, ''Nobody came'')', :'b2'), 'P0001', 'dispute after giving the code');

-- Payable = fixed 300 + visit 50; both appear once.
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.record_payment(:'b2', 50, 'cash');
SELECT public.transition_booking(:'b2', 'in_progress'); SELECT public.transition_booking(:'b2', 'work_completed');
RESET ROLE;
SELECT public.t_assert((SELECT amount_payable FROM public.payments WHERE booking_id = :'b2') = 350, 'payable 350');
SELECT public.t_assert((SELECT array_agg((e.platform_paise, e.pro_paise)::text) FROM public.visit_fee_entries e JOIN public.visit_fees f ON f.id = e.visit_fee_id WHERE f.booking_id = :'b2') = ARRAY['(2000,3000)'], 'one ledger entry');
SELECT public.t_expect('UPDATE public.visit_fee_entries SET pro_paise = 1', '42501', 'ledger is append-only');

-- False arrival: far away, disputed, removed, job goes to another Pro and is
-- charged once for the genuine visit.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_assert(public.mark_arrived(:'b3', 18.52, 73.85, 30)->>'location_check' = 'far', 'far location flagged');
SELECT set_config('request.jwt.claim.sub', :pru2, false);
SELECT public.t_expect(format('SELECT public.dispute_visit(%L, ''Nobody came'')', :'b3'), '42501', 'outsider disputes');
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.dispute_visit(:'b3', 'Nobody came to my flat');
SELECT public.t_expect(format('SELECT public.resolve_visit_fee(gen_random_uuid(), ''waive'', ''please'')'), '42501', 'customer waives own fee');
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT id AS f3 FROM public.visit_fees WHERE booking_id = :'b3' \gset
SELECT public.resolve_visit_fee(:'f3', 'waive', 'Pro was 12 km away', true);
SELECT public.t_assert((SELECT status = 'open' AND pro_id IS NULL FROM public.bookings WHERE id = :'b3'), 'job back in the pool');
SELECT public.t_expect(format('SELECT public.resolve_visit_fee(%L, ''confirm'', ''changed mind'')', :'f3'), 'P0001', 'waived is final');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_expect(format('SELECT public.claim_booking(%L)', :'b3'), 'P0001', 'false-arrival pro reclaims');
SELECT set_config('request.jwt.claim.sub', :pru2, false);
SELECT public.claim_booking(:'b3'); SELECT public.mark_arrived(:'b3', 18.5915, 73.7385, 10);
RESET ROLE;
SELECT public.t_assert((SELECT count(*) FROM public.visit_fees WHERE booking_id = :'b3') = 2 AND (SELECT count(*) FROM public.visit_fees WHERE booking_id = :'b3' AND status = 'claimed') = 1, 'genuine visit charged once');

-- Unanswered for 24 h with a location match: confirmed by the sweeper; the
-- customer can still dispute, which reverses the ledger.
UPDATE public.visit_fees SET arrived_at = now() - interval '25 hours' WHERE booking_id = :'b3' AND status = 'claimed';
SET ROLE service_role; SELECT public.tt_sweep_jobs(); RESET ROLE;
SELECT public.t_assert((SELECT status = 'claimed' AND review_alerted_at IS NOT NULL FROM public.visit_fees WHERE booking_id = :'b3' AND status <> 'waived'), 'location days before the visit goes to staff, not to the bill');
UPDATE public.visit_fees SET review_alerted_at = NULL WHERE booking_id = :'b3' AND status = 'claimed';
UPDATE public.bookings SET preferred_start = now() - interval '25 hours', preferred_end = now() - interval '23 hours' WHERE id = :'b3';
SET ROLE service_role; SELECT public.tt_sweep_jobs(); SELECT public.tt_sweep_jobs(); RESET ROLE;
SELECT public.t_assert((SELECT confirm_method FROM public.visit_fees WHERE booking_id = :'b3' AND status = 'confirmed') = 'location', 'sweeper confirms by location');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.dispute_visit(:'b3', 'I was away, nobody met them');
RESET ROLE;
SELECT public.t_assert((SELECT sum(e.platform_paise + e.pro_paise) FROM public.visit_fee_entries e JOIN public.visit_fees f ON f.id = e.visit_fee_id WHERE f.booking_id = :'b3') = 0, 'dispute reverses the entry');
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT id AS f4 FROM public.visit_fees WHERE booking_id = :'b3' AND status = 'disputed' \gset
SELECT public.resolve_visit_fee(:'f4', 'confirm', 'Security desk log shows the visit');
-- Cancelled after a confirmed arrival: only the visit charge is owed.
SELECT public.transition_booking(:'b3', 'cancelled', 'Customer no longer wants it');
SELECT public.t_assert((SELECT amount_payable FROM public.payments WHERE booking_id = :'b3') = 50, 'only the visit charge after cancellation');
SELECT public.record_payment(:'b3', 50, 'cash');
SELECT public.t_expect(format('SELECT public.resolve_visit_fee(%L, ''waive'', ''goodwill'')', :'f4'), 'P0001', 'waive after payment');
SELECT public.resolve_visit_fee(:'f4', 'refund', 'Goodwill');
SELECT public.t_assert((SELECT status = 'refunded' AND amount_paid = 0 AND amount_refunded = 50 FROM public.payments WHERE booking_id = :'b3'), 'refunded');
SELECT public.t_assert((SELECT sum(platform_paise + pro_paise) FROM public.visit_fee_entries WHERE visit_fee_id = :'f4') = 0, 'refund reverses the split');
SELECT public.t_assert((SELECT (public.visit_fee_totals()->>'platform')::numeric) = (SELECT sum(platform_paise) / 100.0 FROM public.visit_fee_entries), 'staff totals match the ledger');
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.t_expect('SELECT public.visit_fee_totals()', '42501', 'customer reads the split totals');
RESET ROLE;
\echo '  visit charge: ok'
