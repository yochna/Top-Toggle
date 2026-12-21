-- Booking lifecycle through the RPCs: creation rules, assignment, technician
-- responses, state machine, cancellation, notifications, isolation.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

\set bp    '''00000000-0000-0000-0000-0000000000e0'''
\set badm  '''00000000-0000-0000-0000-0000000000e1'''
\set bres  '''00000000-0000-0000-0000-0000000000e2'''
\set btech '''00000000-0000-0000-0000-0000000000e3'''
\set btec2 '''00000000-0000-0000-0000-0000000000e4'''
\set bdesk '''00000000-0000-0000-0000-0000000000e5'''
\set bnosy '''00000000-0000-0000-0000-0000000000e6'''

INSERT INTO auth.users(id, email, email_confirmed_at) VALUES
  (:bp, 'bp@tt.test', now()), (:badm, 'badm@tt.test', now()), (:bres, 'bres@tt.test', now()),
  (:bdesk, 'bdesk@tt.test', now()), (:bnosy, 'bnosy@tt.test', now());
INSERT INTO auth.users(id, phone, phone_confirmed_at) VALUES (:btech, '919822200001', now()), (:btec2, '919822200002', now());
INSERT INTO public.platform_admins(user_id) VALUES (:bp);

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :bp, false);
SELECT public.platform_create_society('Booking Towers', 'BKT', 'Pune') AS soc \gset
SELECT public.platform_add_society_admin(:'soc', :badm);

SELECT set_config('request.jwt.claim.sub', :badm, false);
SELECT public.society_set_staff_role(:'soc', :bdesk, 'helpdesk', true);
UPDATE public.society_settings SET working_days = '{1,2,3,4,5,6,7}', work_start = '08:00', work_end = '20:00', slot_minutes = 120,
  max_bookings_per_slot = 1, cancel_cutoff_hours = 2 WHERE society_id = :'soc';
INSERT INTO public.buildings(society_id, name) VALUES (:'soc', 'T1') RETURNING id AS tw \gset
INSERT INTO public.apartments(society_id, building_id, number) VALUES (:'soc', :'tw', '101') RETURNING id AS apt \gset
INSERT INTO public.apartments(society_id, building_id, number) VALUES (:'soc', :'tw', '102') RETURNING id AS apt2 \gset
INSERT INTO public.apartment_residents(society_id, apartment_id, full_name, email) VALUES (:'soc', :'apt', 'Res One', 'bres@tt.test');
INSERT INTO public.technicians(society_id, full_name, phone) VALUES (:'soc', 'Tech One', '+919822200001') RETURNING id AS t1 \gset
INSERT INTO public.technicians(society_id, full_name, phone) VALUES (:'soc', 'Tech Two', '+919822200002') RETURNING id AS t2 \gset
SELECT id AS elec FROM public.service_categories WHERE society_id = :'soc' AND slug = 'electrician' \gset
SELECT id AS carp FROM public.service_categories WHERE society_id = :'soc' AND slug = 'carpenter' \gset
SELECT id AS plum FROM public.service_categories WHERE society_id = :'soc' AND slug = 'plumber' \gset
SELECT id AS fan FROM public.service_subcategories WHERE category_id = :'elec' ORDER BY display_order LIMIT 1 \gset
INSERT INTO public.technician_skills(technician_id, category_id, society_id) VALUES (:'t1', :'elec', :'soc');
INSERT INTO public.service_pricing(society_id, category_id, pricing_type, amount) VALUES (:'soc', :'elec', 'inspection', 199);
UPDATE public.service_categories SET resident_visible = false WHERE id = :'plum';
RESET ROLE;

-- Tomorrow 10:00 local; and 08:00 for a second slot.
SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date + 1 AS tmr \gset

-- ---------------------------------------------------------------------------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :bres, false);

-- Direct writes are impossible.
DO $$ BEGIN
  INSERT INTO public.bookings(society_id, reference, apartment_id, resident_member_id, category_id, description)
  SELECT society_id, 'X', id, id, id, 'hacked' FROM public.apartments LIMIT 1;
  RAISE EXCEPTION 'ASSERTION FAILED: direct booking insert allowed';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;

-- Not my flat.
DO $$ BEGIN
  PERFORM public.create_booking((SELECT id FROM public.societies WHERE code = 'BKT'),
    (SELECT id FROM public.apartments WHERE number = '102'),
    (SELECT id FROM public.service_categories WHERE slug = 'electrician' AND society_id = (SELECT id FROM public.societies WHERE code = 'BKT')),
    NULL, 'Fan not working', 'normal', (now() AT TIME ZONE 'Asia/Kolkata')::date + 1, '10:00');
  RAISE EXCEPTION 'ASSERTION FAILED: booked for another flat';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;

-- Staff-only service.
DO $$ BEGIN
  PERFORM public.create_booking((SELECT id FROM public.societies WHERE code = 'BKT'),
    (SELECT id FROM public.apartments WHERE number = '101'),
    (SELECT id FROM public.service_categories WHERE slug = 'plumber' AND society_id = (SELECT id FROM public.societies WHERE code = 'BKT')),
    NULL, 'Leaking tap', 'normal', (now() AT TIME ZONE 'Asia/Kolkata')::date + 1, '10:00');
  RAISE EXCEPTION 'ASSERTION FAILED: booked a staff-only service';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE '%not available%' THEN RAISE; END IF;
END $$;

-- Misaligned slot.
DO $$ BEGIN
  PERFORM public.create_booking((SELECT id FROM public.societies WHERE code = 'BKT'), (SELECT id FROM public.apartments WHERE number = '101'),
    (SELECT id FROM public.service_categories WHERE slug = 'electrician' AND society_id = (SELECT id FROM public.societies WHERE code = 'BKT')),
    NULL, 'Fan not working', 'normal', (now() AT TIME ZONE 'Asia/Kolkata')::date + 1, '11:00');
  RAISE EXCEPTION 'ASSERTION FAILED: misaligned slot accepted';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE '%slot is not available%' THEN RAISE; END IF;
END $$;

SELECT (public.create_booking(:'soc', :'apt', :'elec', :'fan', 'Ceiling fan not working', 'normal', :'tmr', '10:00'))->>'id' AS bk \gset
SELECT tests.assert((SELECT status = 'submitted' AND pricing_type = 'inspection' AND base_amount = 199 AND reference ~ '^BKT-[0-9]{4}-0001$'
  FROM public.bookings WHERE id = :'bk'), 'booking created with price snapshot and reference');

-- Double submit guard.
DO $$ BEGIN
  PERFORM public.create_booking((SELECT id FROM public.societies WHERE code = 'BKT'), (SELECT id FROM public.apartments WHERE number = '101'),
    (SELECT id FROM public.service_categories WHERE slug = 'electrician' AND society_id = (SELECT id FROM public.societies WHERE code = 'BKT')),
    (SELECT subcategory_id FROM public.bookings WHERE reference LIKE 'BKT-%'), 'Ceiling fan not working', 'normal', (now() AT TIME ZONE 'Asia/Kolkata')::date + 1, '14:00');
  RAISE EXCEPTION 'ASSERTION FAILED: duplicate accepted';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE '%already raised%' THEN RAISE; END IF;
END $$;

-- Slot capacity (max 1 per slot).
DO $$ BEGIN
  PERFORM public.create_booking((SELECT id FROM public.societies WHERE code = 'BKT'), (SELECT id FROM public.apartments WHERE number = '101'),
    (SELECT id FROM public.service_categories WHERE slug = 'electrician' AND society_id = (SELECT id FROM public.societies WHERE code = 'BKT')),
    NULL, 'Switch board sparking', 'normal', (now() AT TIME ZONE 'Asia/Kolkata')::date + 1, '10:00');
  RAISE EXCEPTION 'ASSERTION FAILED: full slot accepted';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE '%fully booked%' THEN RAISE; END IF;
END $$;

-- Emergency not enabled for electrician by default template? (allow_emergency true for electrician) — plumbing is staff-only; use a category with allow_emergency false.
DO $$ BEGIN
  PERFORM public.create_booking((SELECT id FROM public.societies WHERE code = 'BKT'), (SELECT id FROM public.apartments WHERE number = '101'),
    (SELECT id FROM public.service_categories WHERE slug = 'painting' AND society_id = (SELECT id FROM public.societies WHERE code = 'BKT')),
    NULL, 'Paint emergency', 'emergency');
  RAISE EXCEPTION 'ASSERTION FAILED: emergency accepted for painting';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE '%Emergency requests are not available%' THEN RAISE; END IF;
END $$;

-- Resident cannot acknowledge or assign.
DO $$ BEGIN
  PERFORM public.transition_booking((SELECT id FROM public.bookings WHERE reference LIKE 'BKT-%' LIMIT 1), 'received');
  RAISE EXCEPTION 'ASSERTION FAILED: resident acknowledged';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE '%cannot move%' THEN RAISE; END IF;
END $$;
DO $$ BEGIN
  PERFORM public.assign_booking((SELECT id FROM public.bookings WHERE reference LIKE 'BKT-%' LIMIT 1), (SELECT id FROM public.technicians WHERE full_name = 'Tech One'), now() + interval '1 day', now() + interval '1 day 2 hours');
  RAISE EXCEPTION 'ASSERTION FAILED: resident assigned';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;

SELECT tests.assert((SELECT count(*) FROM public.notifications WHERE user_id IN (:badm, :bdesk) AND entity_id = :'bk') = 2, 'office notified of new request');

-- Outsider sees nothing.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :bnosy, false);
SELECT tests.assert((SELECT count(*) FROM public.bookings) = 0, 'outsider sees no bookings');

-- Helpdesk: acknowledge, get suggestions, assign.
SELECT set_config('request.jwt.claim.sub', :bdesk, false);
SELECT public.transition_booking(:'bk', 'received');
SELECT (public.tt_local_ts(:'soc', :'tmr', '10:00')) AS s1 \gset
SELECT (public.tt_local_ts(:'soc', :'tmr', '12:00')) AS e1 \gset
SELECT tests.assert((SELECT technician_id FROM public.suggest_technicians(:'bk', :'s1', :'e1') LIMIT 1) = :'t1', 'skilled technician suggested first');
SELECT public.assign_booking(:'bk', :'t2', :'s1', :'e1');
-- Reassign to the skilled one.
SELECT public.assign_booking(:'bk', :'t1', :'s1', :'e1', 'Bring a ladder');
SELECT tests.assert((SELECT count(*) FROM public.booking_assignments WHERE booking_id = :'bk' AND status = 'pending') = 1, 'single live assignment after reassign');

-- Tech Two no longer sees it; Tech One does.
SELECT set_config('request.jwt.claim.sub', :btec2, false);
SELECT tests.assert((SELECT count(*) FROM public.bookings WHERE id = :'bk') = 0, 'released technician loses visibility');
SELECT set_config('request.jwt.claim.sub', :btech, false);
SELECT tests.assert((SELECT count(*) FROM public.bookings WHERE id = :'bk') = 1, 'assigned technician sees the job');
-- Cannot start before accepting.
DO $$ BEGIN
  PERFORM public.transition_booking((SELECT id FROM public.bookings LIMIT 1), 'on_the_way');
  RAISE EXCEPTION 'ASSERTION FAILED: moved before accepting';
EXCEPTION WHEN raise_exception OR insufficient_privilege THEN
  IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF;
END $$;
SELECT tests.assert((SELECT count(*) FROM public.job_contact(:'bk')) = 0, 'no resident contact before accepting');
SELECT tests.assert((SELECT count(*) FROM public.apartment_residents) = 0, 'technician cannot read the resident roster');
SELECT public.respond_assignment(:'bk', true);
SELECT tests.assert((SELECT full_name FROM public.job_contact(:'bk')) = 'Res One', 'resident contact after accepting');
SELECT set_config('request.jwt.claim.sub', :btec2, false);
SELECT tests.assert((SELECT count(*) FROM public.job_contact(:'bk')) = 0, 'other technician gets no contact');
-- Own availability: allowed values only, and only while the society allows it.
SELECT public.set_my_availability(:'soc', 'busy');
DO $$ BEGIN
  PERFORM public.set_my_availability((SELECT id FROM public.societies WHERE code = 'BKT'), 'on_leave');
  RAISE EXCEPTION 'ASSERTION FAILED: technician set own leave';
EXCEPTION WHEN invalid_parameter_value THEN NULL; END $$;
SELECT set_config('request.jwt.claim.sub', :bres, false);
DO $$ BEGIN
  PERFORM public.set_my_availability((SELECT id FROM public.societies WHERE code = 'BKT'), 'busy');
  RAISE EXCEPTION 'ASSERTION FAILED: resident set technician availability';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;
SELECT tests.assert((SELECT availability FROM public.technicians WHERE id = :'t2') = 'busy', 'technician updated own availability');
UPDATE public.society_settings SET technicians_set_own_availability = false WHERE society_id = :'soc';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :btec2, false);
DO $$ BEGIN
  PERFORM public.set_my_availability((SELECT id FROM public.societies WHERE code = 'BKT'), 'available');
  RAISE EXCEPTION 'ASSERTION FAILED: self-service availability while disabled';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT set_config('request.jwt.claim.sub', :btech, false);
SELECT public.transition_booking(:'bk', 'on_the_way');
SELECT public.transition_booking(:'bk', 'arrived');
SELECT public.transition_booking(:'bk', 'in_progress');
-- Technician cannot close.
DO $$ BEGIN
  PERFORM public.transition_booking((SELECT id FROM public.bookings LIMIT 1), 'closed');
  RAISE EXCEPTION 'ASSERTION FAILED: technician closed';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF;
END $$;
SELECT public.transition_booking(:'bk', 'work_completed', 'Replaced capacitor');

-- Resident reopens, technician completes again, resident closes.
SELECT set_config('request.jwt.claim.sub', :bres, false);
SELECT public.transition_booking(:'bk', 'in_progress', 'Fan still slow');
SELECT set_config('request.jwt.claim.sub', :btech, false);
SELECT public.transition_booking(:'bk', 'work_completed');
SELECT set_config('request.jwt.claim.sub', :bres, false);
SELECT public.transition_booking(:'bk', 'closed');
SELECT set_config('request.jwt.claim.sub', :btech, false);
SELECT tests.assert((SELECT count(*) FROM public.job_contact(:'bk')) = 0, 'no contact once the job is closed');
RESET ROLE;
SELECT tests.assert((SELECT status = 'closed' AND closed_at IS NOT NULL AND completed_at IS NOT NULL FROM public.bookings WHERE id = :'bk'), 'booking closed');
SELECT tests.assert((SELECT status FROM public.booking_assignments WHERE booking_id = :'bk' AND technician_id = :'t1' AND status <> 'cancelled') = 'completed', 'assignment completed');
SELECT tests.assert((SELECT count(*) FROM public.booking_status_history WHERE booking_id = :'bk') >= 11, 'full history recorded');
SELECT tests.assert((SELECT count(*) FROM public.notifications WHERE user_id = :bres AND entity_id = :'bk') >= 4, 'resident notified along the way');

-- Second booking: overlap, decline and cancel paths.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :bres, false);
SELECT (public.create_booking(:'soc', :'apt', :'elec', NULL, 'Socket not working', 'urgent', :'tmr', '14:00'))->>'id' AS bk2 \gset
SELECT set_config('request.jwt.claim.sub', :badm, false);
SELECT (public.tt_local_ts(:'soc', :'tmr', '14:00')) AS s2 \gset
SELECT public.assign_booking(:'bk2', :'t2', :'s2', :'s2'::timestamptz + interval '2 hours');
-- Another booking overlapping for the same technician is refused.
SELECT (public.create_booking(:'soc', :'apt', :'carp', NULL, 'Office booking', 'normal', :'tmr', '16:00', (SELECT member_id FROM public.apartment_residents WHERE email = 'bres@tt.test')))->>'id' AS bk3 \gset
DO $$ BEGIN
  PERFORM public.assign_booking((SELECT id FROM public.bookings WHERE description = 'Office booking'),
    (SELECT id FROM public.technicians WHERE full_name = 'Tech Two'),
    (SELECT scheduled_start FROM public.bookings WHERE description = 'Socket not working') + interval '1 hour',
    (SELECT scheduled_start FROM public.bookings WHERE description = 'Socket not working') + interval '3 hours');
  RAISE EXCEPTION 'ASSERTION FAILED: overlapping assignment';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE '%already has a job%' THEN RAISE; END IF;
END $$;
SELECT tests.assert((SELECT source = 'admin' FROM public.bookings WHERE id = :'bk3'), 'office booking marked as admin source');

SELECT set_config('request.jwt.claim.sub', :btec2, false);
DO $$ BEGIN
  PERFORM public.respond_assignment((SELECT id FROM public.bookings WHERE description = 'Socket not working'), false, '');
  RAISE EXCEPTION 'ASSERTION FAILED: decline without reason';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF;
END $$;
SELECT public.respond_assignment(:'bk2', false, 'On another site');
RESET ROLE;
SELECT tests.assert((SELECT status = 'received' AND technician_id IS NULL FROM public.bookings WHERE id = :'bk2'), 'declined job returns to the office');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :bres, false);
DO $$ BEGIN
  PERFORM public.transition_booking((SELECT id FROM public.bookings WHERE description = 'Socket not working'), 'cancelled', '');
  RAISE EXCEPTION 'ASSERTION FAILED: cancel without reason';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF;
END $$;
SELECT public.reschedule_booking(:'bk2', :'tmr', '18:00');
SELECT public.transition_booking(:'bk2', 'cancelled', 'Fixed it myself');
RESET ROLE;
SELECT tests.assert((SELECT status = 'cancelled' AND cancel_reason = 'Fixed it myself' FROM public.bookings WHERE id = :'bk2'), 'resident cancelled with reason');

-- Cutoff: resident cannot cancel too close to the visit.
UPDATE public.society_settings SET cancel_cutoff_hours = 72 WHERE society_id = :'soc';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :bres, false);
DO $$ BEGIN
  PERFORM public.transition_booking((SELECT id FROM public.bookings WHERE description = 'Office booking'), 'cancelled', 'Changed my mind');
  RAISE EXCEPTION 'ASSERTION FAILED: cancelled inside cutoff';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE '%too close%' THEN RAISE; END IF;
END $$;
-- Office can still cancel.
SELECT set_config('request.jwt.claim.sub', :badm, false);
SELECT public.transition_booking(:'bk3', 'cancelled', 'Resident called');
SELECT public.add_internal_note(:'bk3', 'Called resident, will rebook next week');
SELECT set_config('request.jwt.claim.sub', :bres, false);
SELECT tests.assert((SELECT count(*) FROM public.booking_internal_notes) = 0, 'residents cannot read internal notes');
DO $$ BEGIN
  PERFORM public.add_internal_note((SELECT id FROM public.bookings WHERE description = 'Office booking'), 'sneaky');
  RAISE EXCEPTION 'ASSERTION FAILED: resident wrote internal note';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT tests.assert((SELECT count(*) FROM public.booking_slots(:'soc', :'tmr', 1) WHERE slot = '10:00' AND NOT available AND reason = 'full') = 1, 'slot calendar shows full slot');
RESET ROLE;

\echo '  booking flow: OK'
