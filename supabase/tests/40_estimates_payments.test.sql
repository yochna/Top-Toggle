-- Phase 4: estimates, manual payments, receipts, refunds, reviews, complaints.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

\set pp    '''00000000-0000-0000-0000-0000000000f0'''
\set padm  '''00000000-0000-0000-0000-0000000000f1'''
\set pres  '''00000000-0000-0000-0000-0000000000f2'''
\set ptech '''00000000-0000-0000-0000-0000000000f3'''
\set pdesk '''00000000-0000-0000-0000-0000000000f5'''
\set pnosy '''00000000-0000-0000-0000-0000000000f6'''

INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
  (:pp, 'pp@tt.test', now()), (:padm, 'padm@tt.test', now()), (:pres, 'pres@tt.test', now()),
  (:pdesk, 'pdesk@tt.test', now()), (:pnosy, 'pnosy@tt.test', now()), (:ptech, 'ptech@tt.test', now());
INSERT INTO public.platform_admins(user_id) VALUES (:pp);

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :pp, false);
SELECT public.platform_create_society('Pay Towers', 'PAY', 'Pune') AS soc \gset
SELECT public.platform_add_society_admin(:'soc', :padm);
SELECT set_config('request.jwt.claim.sub', :padm, false);
SELECT public.society_set_staff_role(:'soc', :pdesk, 'helpdesk', true);
UPDATE public.society_settings SET working_days = '{1,2,3,4,5,6,7}', work_start = '08:00', work_end = '20:00', slot_minutes = 120
  WHERE society_id = :'soc';
INSERT INTO public.buildings(society_id, name) VALUES (:'soc', 'T1') RETURNING id AS tw \gset
INSERT INTO public.apartments(society_id, building_id, number) VALUES (:'soc', :'tw', '101') RETURNING id AS apt \gset
INSERT INTO public.apartment_residents(society_id, apartment_id, full_name, email) VALUES (:'soc', :'apt', 'Pay Resident', 'pres@tt.test');
INSERT INTO public.technicians(society_id, full_name, phone, email) VALUES (:'soc', 'Pay Tech', '+919822200009', 'ptech@tt.test') RETURNING id AS t1 \gset
SELECT id AS elec FROM public.service_categories WHERE society_id = :'soc' AND slug = 'electrician' \gset
INSERT INTO public.service_pricing(society_id, category_id, pricing_type, amount) VALUES (:'soc', :'elec', 'inspection', 199);
RESET ROLE;
SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date + 1 AS tmr \gset

-- Booking through to work in progress.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :pres, false);
SELECT (public.create_booking(:'soc', :'apt', :'elec', NULL, 'Wiring sparks in kitchen', 'normal', :'tmr', '10:00')->>'id') AS bk \gset
SELECT set_config('request.jwt.claim.sub', :pdesk, false);
SELECT public.transition_booking(:'bk', 'received');
SELECT public.assign_booking(:'bk', :'t1', public.tt_local_ts(:'soc', :'tmr', '10:00'), public.tt_local_ts(:'soc', :'tmr', '12:00'));
SELECT set_config('request.jwt.claim.sub', :ptech, false);
SELECT public.respond_assignment(:'bk', true);

-- Estimate only once on site.
DO $$ BEGIN
  PERFORM public.submit_estimate((SELECT id FROM public.bookings LIMIT 1), 'Rewire', '[{"kind":"labour","description":"Rewire","quantity":1,"unit_price":100}]');
  RAISE EXCEPTION 'ASSERTION FAILED: estimate before arrival';
EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF; END $$;
SELECT public.transition_booking(:'bk', 'arrived');
SELECT public.transition_booking(:'bk', 'in_progress');
-- Bad lines rejected.
DO $$ BEGIN
  PERFORM public.submit_estimate((SELECT id FROM public.bookings LIMIT 1), 'Rewire', '[{"kind":"labour","description":"Rewire","quantity":0,"unit_price":100}]');
  RAISE EXCEPTION 'ASSERTION FAILED: zero quantity';
EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF; END $$;
SELECT public.submit_estimate(:'bk', 'Replace wiring', '[{"kind":"labour","description":"Electrician hours","quantity":2,"unit_price":300},{"kind":"material","description":"Wire 10m","quantity":1,"unit_price":150}]') AS est1 \gset
-- A revision supersedes the first.
SELECT public.submit_estimate(:'bk', 'Replace wiring and switch', '[{"kind":"labour","description":"Electrician hours","quantity":2,"unit_price":300},{"kind":"material","description":"Wire 10m","quantity":1,"unit_price":150},{"kind":"material","description":"Switch","quantity":1,"unit_price":0}]') AS est \gset
RESET ROLE;
SELECT tests.assert((SELECT status FROM public.booking_estimates WHERE id = :'est1') = 'superseded', 'revision supersedes the pending estimate');
SELECT tests.assert((SELECT total_amount = 750 AND labour_amount = 600 AND material_amount = 150 AND version = 2 FROM public.booking_estimates WHERE id = :'est'), 'estimate totals computed server-side');
SELECT tests.assert((SELECT status FROM public.bookings WHERE id = :'bk') = 'awaiting_approval', 'booking awaits approval');
SELECT tests.assert((SELECT count(*) FROM public.notifications WHERE user_id = :pres AND event = 'estimate.submitted') >= 1, 'resident notified of estimate');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :ptech, false);
DO $$ BEGIN
  PERFORM public.decide_estimate((SELECT id FROM public.booking_estimates WHERE status = 'pending'), true);
  RAISE EXCEPTION 'ASSERTION FAILED: technician approved own estimate';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  PERFORM public.transition_booking((SELECT id FROM public.bookings LIMIT 1), 'work_completed');
  RAISE EXCEPTION 'ASSERTION FAILED: completed while awaiting approval';
EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF; END $$;
SELECT set_config('request.jwt.claim.sub', :pdesk, false);
DO $$ BEGIN
  PERFORM public.decide_estimate((SELECT id FROM public.booking_estimates WHERE status = 'pending'), true);
  RAISE EXCEPTION 'ASSERTION FAILED: office approved without a note';
EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF; END $$;
SELECT set_config('request.jwt.claim.sub', :pres, false);
DO $$ BEGIN
  PERFORM public.decide_estimate((SELECT id FROM public.booking_estimates WHERE status = 'pending'), false);
  RAISE EXCEPTION 'ASSERTION FAILED: rejected without reason';
EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF; END $$;
SELECT tests.assert((SELECT count(*) FROM public.estimate_items ei JOIN public.booking_estimates e ON e.id = ei.estimate_id WHERE e.id = :'est') = 3, 'resident sees estimate lines');
SELECT public.decide_estimate(:'est', true);
RESET ROLE;
SELECT tests.assert((SELECT status FROM public.bookings WHERE id = :'bk') = 'in_progress', 'approval resumes work');
SELECT tests.assert((SELECT amount_payable FROM public.payments WHERE booking_id = :'bk') = 949, 'payable = inspection 199 + approved 750');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :ptech, false);
SELECT tests.assert((SELECT count(*) FROM public.payments) = 0, 'technician cannot see payments');
SELECT public.transition_booking(:'bk', 'work_completed');
SELECT set_config('request.jwt.claim.sub', :pres, false);
SELECT public.transition_booking(:'bk', 'closed');

-- Payments: helpdesk cannot record; gateway refused; references required; no overpayment.
SELECT set_config('request.jwt.claim.sub', :pdesk, false);
DO $$ BEGIN
  PERFORM public.record_payment((SELECT id FROM public.bookings LIMIT 1), 100, 'cash');
  RAISE EXCEPTION 'ASSERTION FAILED: helpdesk recorded payment';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT set_config('request.jwt.claim.sub', :padm, false);
DO $$ BEGIN
  PERFORM public.record_payment((SELECT id FROM public.bookings WHERE reference LIKE 'PAY-%' LIMIT 1), 100, 'gateway', 'pay_123');
  RAISE EXCEPTION 'ASSERTION FAILED: gateway payment accepted';
EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Online payments are not enabled%' THEN RAISE; END IF; END $$;
DO $$ BEGIN
  PERFORM public.record_payment((SELECT id FROM public.bookings WHERE reference LIKE 'PAY-%' LIMIT 1), 100, 'upi');
  RAISE EXCEPTION 'ASSERTION FAILED: UPI without reference';
EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF; END $$;
DO $$ BEGIN
  PERFORM public.record_payment((SELECT id FROM public.bookings WHERE reference LIKE 'PAY-%' LIMIT 1), 1000, 'cash');
  RAISE EXCEPTION 'ASSERTION FAILED: overpayment';
EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%more than the balance%' THEN RAISE; END IF; END $$;
SELECT (public.record_payment(:'bk', 500, 'cash')->>'receipt_id') AS rc1 \gset
SELECT tests.assert((SELECT status FROM public.payments WHERE booking_id = :'bk') = 'partially_paid', 'part payment');
SELECT tests.assert((SELECT receipt_number ~ '^RCT-PAY-[0-9]{4}-0001$' FROM public.payment_receipts WHERE id = :'rc1'), 'receipt numbered per society');
SELECT public.record_payment(:'bk', 400, 'upi', 'UPI-777') ->> 'status' AS st \gset
DO $$ BEGIN
  PERFORM public.record_payment((SELECT id FROM public.bookings WHERE reference LIKE 'PAY-%' LIMIT 1), 49, 'upi', 'UPI-777');
  RAISE EXCEPTION 'ASSERTION FAILED: duplicate reference';
EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%already recorded%' THEN RAISE; END IF; END $$;
SELECT public.record_payment(:'bk', 49, 'upi', 'UPI-778');
SELECT tests.assert((SELECT status = 'paid' AND amount_paid = 949 FROM public.payments WHERE booking_id = :'bk'), 'fully paid');

-- Receipt visibility.
SELECT tests.assert((public.receipt_details(:'rc1')->>'amount')::numeric = 500, 'office reads receipt');
SELECT set_config('request.jwt.claim.sub', :pres, false);
SELECT tests.assert((public.receipt_details(:'rc1')->>'resident') = 'Pay Resident', 'resident reads own receipt');
SELECT tests.assert((SELECT count(*) FROM public.payment_transactions) = 3, 'resident sees own transactions');
SELECT set_config('request.jwt.claim.sub', :ptech, false);
SELECT tests.assert(public.receipt_details(:'rc1') IS NULL, 'technician cannot read receipt');
SELECT set_config('request.jwt.claim.sub', :pnosy, false);
SELECT tests.assert(public.receipt_details(:'rc1') IS NULL, 'outsider cannot read receipt');

-- Refund, void, payable override.
SELECT set_config('request.jwt.claim.sub', :padm, false);
SELECT public.record_refund(:'bk', 100, 'Switch not needed');
SELECT tests.assert((SELECT status = 'paid' AND amount_paid = 849 AND amount_refunded = 100 AND amount_payable = 849 FROM public.payments WHERE booking_id = :'bk'), 'refund lowers paid and payable; no balance re-opens');
SELECT public.void_payment((SELECT transaction_id FROM public.payment_receipts WHERE id = :'rc1'), 'Entered twice');
SELECT tests.assert((SELECT amount_paid = 349 AND status = 'partially_paid' FROM public.payments WHERE booking_id = :'bk'), 'void reverses the entry and re-opens the balance');
SELECT tests.assert((public.receipt_details(:'rc1')->>'void')::boolean, 'voided receipt marked void');
DO $$ BEGIN
  PERFORM public.set_amount_payable((SELECT id FROM public.bookings WHERE reference LIKE 'PAY-%' LIMIT 1), 100, 'Discount');
  RAISE EXCEPTION 'ASSERTION FAILED: payable below collected';
EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF; END $$;
SELECT public.set_amount_payable(:'bk', 349, 'Goodwill discount after complaint');
SELECT tests.assert((SELECT status = 'paid' AND payable_overridden FROM public.payments WHERE booking_id = :'bk'), 'override settles the balance');
RESET ROLE;
SELECT tests.assert((SELECT count(*) FROM public.audit_logs WHERE society_id = :'soc' AND action LIKE 'payment.%') >= 6, 'payments audited');

-- Reviews.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :pres, false);
SELECT public.submit_review(:'bk', 2, 'Took two visits');
DO $$ BEGIN
  PERFORM public.submit_review((SELECT id FROM public.bookings LIMIT 1), 5, 'again');
  RAISE EXCEPTION 'ASSERTION FAILED: second review';
EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF; END $$;
SELECT set_config('request.jwt.claim.sub', :ptech, false);
SELECT tests.assert((SELECT rating FROM public.reviews WHERE booking_id = :'bk') = 2, 'technician sees own rating');
RESET ROLE;
SELECT tests.assert((SELECT count(*) FROM public.notifications WHERE event = 'review.low' AND user_id IN (:padm, :pdesk)) = 2, 'low rating alerts complaint staff');

-- Complaints.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :pres, false);
SELECT (public.raise_complaint(:'soc', :'bk', 'Sparks again', 'The kitchen switch sparks again', true)->>'id') AS cmp \gset
DO $$ BEGIN
  PERFORM public.raise_complaint((SELECT id FROM public.societies WHERE code = 'PAY'), (SELECT id FROM public.bookings LIMIT 1), 'Again', 'Still sparking badly', false);
  RAISE EXCEPTION 'ASSERTION FAILED: duplicate open complaint';
EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%already an open complaint%' THEN RAISE; END IF; END $$;
DO $$ BEGIN
  PERFORM public.update_complaint((SELECT id FROM public.complaints LIMIT 1), 'resolved', 'I fixed it');
  RAISE EXCEPTION 'ASSERTION FAILED: resident resolved';
EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF; END $$;
SELECT public.update_complaint(:'cmp', 'open', 'Photo of the switch attached at the office');
SELECT set_config('request.jwt.claim.sub', :ptech, false);
SELECT tests.assert((SELECT count(*) FROM public.complaints) = 0, 'technician cannot read complaints');
SELECT set_config('request.jwt.claim.sub', :pdesk, false);
SELECT public.update_complaint(:'cmp', 'in_review', 'Check the technician''s notes', true);
SELECT (public.create_revisit(:'cmp', :'tmr', '12:00')->>'id') AS rv \gset
DO $$ BEGIN
  PERFORM public.update_complaint((SELECT id FROM public.complaints LIMIT 1), 'resolved', NULL);
  RAISE EXCEPTION 'ASSERTION FAILED: resolved without outcome';
EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF; END $$;
SELECT public.update_complaint(:'cmp', 'resolved', 'Switch replaced on the revisit');
SELECT set_config('request.jwt.claim.sub', :pres, false);
SELECT tests.assert((SELECT count(*) FROM public.complaint_history WHERE complaint_id = :'cmp' AND note LIKE '%technician''s notes%') = 0, 'internal complaint note hidden from resident');
SELECT tests.assert((SELECT status = 'resolved' AND resolution LIKE 'Switch replaced%' FROM public.complaints WHERE id = :'cmp'), 'resident sees outcome');
SELECT public.update_complaint(:'cmp', 'open', 'Still sparks');
RESET ROLE;
SELECT tests.assert((SELECT revisit_of = :'bk' AND pricing_type = 'free' AND base_amount = 0 AND source = 'helpdesk' FROM public.bookings WHERE id = :'rv'), 'free revisit booked against the original');
SELECT tests.assert((SELECT revisit_booking_id FROM public.complaints WHERE id = :'cmp') = :'rv', 'complaint links the revisit');
SELECT tests.assert((SELECT status = 'open' AND resolution IS NULL FROM public.complaints WHERE id = :'cmp'), 'resident reopened');
SELECT tests.assert((SELECT count(*) FROM public.notifications WHERE user_id IN (:padm, :pdesk) AND event = 'complaint.raised') = 2, 'complaint staff notified');

\echo '  estimates & payments: OK'
