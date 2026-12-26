-- Estimates & approvals, manual payments (Pro cash/UPI only), receipts,
-- refunds, reviews, complaints + revisit offer, email queue, reports.
-- Follows a job that was already under way before the new flow.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

\set fin  '''20000000-0000-0000-0000-000000000001'''
\set sup  '''20000000-0000-0000-0000-000000000002'''
\set cus  '''20000000-0000-0000-0000-000000000003'''
\set prou '''20000000-0000-0000-0000-000000000004'''
\set nosy '''20000000-0000-0000-0000-000000000005'''

INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
  (:fin, 'fin@tt.test', now()), (:sup, 'sup@tt.test', now()), (:cus, 'cus@tt.test', now()),
  (:prou, 'prou@tt.test', now()), (:nosy, 'nosy@tt.test', now());
INSERT INTO public.staff_members(user_id) VALUES (:fin), (:sup);
INSERT INTO public.staff_roles(user_id, role_id) SELECT :fin, id FROM public.roles WHERE key = 'finance';
INSERT INTO public.staff_roles(user_id, role_id) SELECT :sup, id FROM public.roles WHERE key = 'operations';
INSERT INTO public.staff_roles(user_id, role_id) SELECT :sup, id FROM public.roles WHERE key = 'support';
INSERT INTO public.service_areas(pincode, area_name, city) VALUES ('411045', 'Baner', 'Pune');
SELECT id AS carp FROM public.service_categories WHERE slug = 'carpenter' \gset
INSERT INTO public.service_pricing(category_id, pricing_type, amount) VALUES (:'carp', 'inspection', 149);
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 2) AS day2 \gset

-- A carpenter Pro in Baner, verified by operations.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.save_pro_profile('Carpenter Pro', '+919800000010', NULL, 9, ARRAY[:'carp']::uuid[], 'Baner', '411045', 18.559, 73.786, 8, NULL, 'carpenter@upi') AS pid \gset
SELECT set_config('request.jwt.claim.sub', :fin, false);
SELECT public.t_expect(format('SELECT public.review_pro(%L, ''suspend'')', :'pid'), '42501', 'finance reviews pros');
RESET ROLE;
UPDATE public.pros SET status = 'approved', approved_by = :sup, approved_at = now() WHERE id = :'pid';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.set_my_availability('available');

-- Customer requests a repair; Pro claims and works.
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.save_address(NULL, 'Home', 'Cust', '+919833333333', 'B-4 Baner Rd', NULL, NULL, 'Baner', 'Pune', 'MH', '411045', 18.561, 73.789, 'map') AS addr \gset
SELECT (public.t_book(:'addr', :'carp', NULL, 'Wardrobe door hinge broken', 'normal', :'day2', '12:00', NULL, 50)->>'id') AS b \gset
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_old_job(:'b');
SELECT public.t_expect(format('SELECT public.submit_estimate(%L, %L, %L)', :'b', 'Hinges', '[{"kind":"material","description":"Hinge","quantity":2,"unit_price":120}]'), 'P0001', 'estimate before arrival');
SELECT public.transition_booking(:'b', 'arrived');
SELECT public.t_expect(format('SELECT public.record_payment(%L, 100, ''cash'')', :'b'), 'P0001', 'pro records payment before completion');
SELECT public.t_expect(format('SELECT public.record_payment(%L, 50, ''cash'')', :'b'), 'P0001', 'visit charge before arrival is confirmed');
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.confirm_visit(:'b');
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_expect(format('SELECT public.record_payment(%L, 100, ''cash'')', :'b'), 'P0001', 'more than the visit charge at the door');
SELECT public.t_expect(format('SELECT public.submit_estimate(%L, ''Hinges'', ''[{"kind":"material","description":"Hinge","quantity":2,"unit_price":120}]'')', :'b'), 'P0001', 'estimate before the visit charge is paid');
SELECT public.record_payment(:'b', 50, 'cash');
SELECT public.submit_estimate(:'b', 'Replace two hinges and realign door',
  '[{"kind":"material","description":"Soft-close hinge","quantity":2,"unit_price":120},{"kind":"labour","description":"Fitting","quantity":1,"unit_price":200}]') AS est \gset
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = :'b') = 'awaiting_approval', 'awaiting approval');
SELECT public.t_expect(format('SELECT public.decide_estimate(%L, true)', :'est'), '42501', 'pro approves own estimate');

SELECT set_config('request.jwt.claim.sub', :nosy, false);
SELECT public.t_assert((SELECT count(*) FROM public.booking_estimates) = 0, 'outsider sees no estimates');
SELECT public.t_expect(format('SELECT public.decide_estimate(%L, true)', :'est'), '42501', 'outsider approves');

SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.t_assert((SELECT total_amount FROM public.booking_estimates WHERE id = :'est'::uuid) = 440, 'estimate total 440');
SELECT public.decide_estimate(:'est'::uuid, true);
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = :'b') = 'in_progress', 'back in progress');

SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.transition_booking(:'b', 'work_completed');
SELECT set_config('request.jwt.claim.sub', :cus, false);
-- inspection 149 + approved 440 + visit charge 50
SELECT public.t_assert((SELECT amount_payable FROM public.payments WHERE booking_id = :'b') = 639, 'payable 639, got ' || (SELECT amount_payable FROM public.payments WHERE booking_id = :'b'));
SELECT public.t_expect(format('SELECT public.record_payment(%L, 100, ''cash'')', :'b'), '42501', 'customer records own payment');
SELECT public.t_expect('UPDATE public.payments SET amount_paid = amount_payable', '42501', 'customer edits payment');

-- Pro: cash/UPI only, UPI needs a reference, cannot overpay, no gateway.
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_expect(format('SELECT public.record_payment(%L, 100, ''bank_transfer'', ''UTR1'')', :'b'), 'P0001', 'pro records bank transfer');
SELECT public.t_expect(format('SELECT public.record_payment(%L, 100, ''gateway'', ''x'')', :'b'), 'P0001', 'gateway recorded');
SELECT public.t_expect(format('SELECT public.record_payment(%L, 100, ''upi'')', :'b'), 'P0001', 'upi without reference');
SELECT public.t_expect(format('SELECT public.record_payment(%L, 600, ''cash'')', :'b'), 'P0001', 'overpayment');
SELECT public.record_payment(:'b', 250, 'cash') AS r1 \gset
SELECT public.record_payment(:'b', 339, 'upi', 'UPI123456') AS r2 \gset
SELECT public.t_expect(format('SELECT public.record_payment(%L, 1, ''upi'', ''UPI123456'')', :'b'), 'P0001', 'duplicate UPI ref / nothing due');
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.t_assert((SELECT status FROM public.payments WHERE booking_id = :'b') = 'paid', 'paid in full');
SELECT public.t_assert((SELECT count(*) FROM public.payment_receipts) = 3, 'customer sees 3 receipts');
SELECT public.t_assert(public.receipt_details((SELECT id FROM public.payment_receipts ORDER BY receipt_number LIMIT 1)) IS NOT NULL, 'receipt details');
SELECT set_config('request.jwt.claim.sub', :nosy, false);
SELECT public.t_assert((SELECT count(*) FROM public.payment_receipts) = 0, 'outsider sees no receipts');

-- Finance: refund, void.
SELECT set_config('request.jwt.claim.sub', :fin, false);
SELECT public.record_refund(:'b', 89, 'Hinge was cheaper', 'RF-1');
SELECT public.t_assert((SELECT amount_refunded FROM public.payments WHERE booking_id = :'b') = 89, 'refund recorded');

-- Customer closes, reviews, complains with revisit.
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.transition_booking(:'b', 'closed');
SELECT public.t_expect(format('SELECT public.submit_review(%L, 6)', :'b'), 'P0001', 'rating out of range');
SELECT public.submit_review(:'b', 2, 'Door still sags');
SELECT public.t_expect(format('SELECT public.submit_review(%L, 5)', :'b'), 'P0001', 'second review');
RESET ROLE;
SELECT public.t_assert((SELECT rating_avg FROM public.pros WHERE id = :'pid') = 2 AND (SELECT rating_count FROM public.pros WHERE id = :'pid') = 1, 'pro rating updated');
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.notifications n JOIN public.staff_members s ON s.user_id = n.user_id WHERE n.event LIKE 'review%'), 'staff alerted on low rating');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.raise_complaint(:'b', 'Door sags', 'The door still drops after the repair.', true) AS cmp \gset
SELECT set_config('request.jwt.claim.sub', :nosy, false);
SELECT public.t_assert((SELECT count(*) FROM public.complaints) = 0, 'outsider sees no complaints');
SELECT set_config('request.jwt.claim.sub', :sup, false);
SELECT public.create_revisit((:'cmp'::jsonb->>'id')::uuid, :'day2', '16:00') AS rv \gset
SELECT public.t_assert((SELECT pricing_type FROM public.bookings WHERE id = (:'rv'::jsonb->>'id')::uuid) = 'free', 'revisit is free');
SELECT public.t_assert((SELECT status = 'open' AND flow = 2 AND visit_fee = 0 FROM public.bookings WHERE id = (:'rv'::jsonb->>'id')::uuid), 'revisit waits for our team and costs nothing');

-- Reports & audit: permission-gated.
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_expect(format('SELECT public.report_summary(%L, %L)', current_date - 30, current_date + 30), '42501', 'pro reads reports');
SELECT public.t_assert((SELECT count(*) FROM public.audit_logs) = 0, 'pro reads audit');
SELECT set_config('request.jwt.claim.sub', :fin, false);
SELECT public.report_summary(current_date - 30, current_date + 30) AS rep \gset
SELECT public.t_assert((:'rep'::jsonb->'totals'->>'created')::int >= 4, 'report counts jobs');
SELECT public.t_assert((:'rep'::jsonb->'money'->>'collected')::numeric >= 639, 'report money collected');
SELECT public.t_assert((:'rep'::jsonb->'money'->>'collected_by_pros')::numeric >= 639, 'collected by pros');
RESET ROLE;

-- Email queue: rows queued for users with email; worker claim is service_role only.
SELECT public.t_assert((SELECT count(*) FROM public.notification_delivery_logs) > 0, 'emails queued');
SET ROLE authenticated;
SELECT public.t_expect('SELECT * FROM public.tt_claim_email_batch(5)', '42501', 'authenticated claims emails');
RESET ROLE;
-- Ten minutes later: email is the fallback.
UPDATE public.notification_delivery_logs SET next_attempt_at = now() WHERE channel = 'email' AND status = 'queued';
SET ROLE service_role;
SELECT public.t_assert((SELECT count(*) FROM public.tt_claim_email_batch(5)) BETWEEN 1 AND 5, 'service role claims a batch');
RESET ROLE;
\echo '  money, reviews, complaints, reports: ok'
