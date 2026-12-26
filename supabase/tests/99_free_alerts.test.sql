-- Confirmation, rating reminder, email as a fallback, waking the website (20261231001700).
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set a '''99000000-0000-0000-0000-000000000001'''
\set b '''99000000-0000-0000-0000-000000000002'''
SELECT set_config('request.jwt.claim.sub', '', false);
INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (:a, 'fa1@tt.test', now()), (:b, 'fa2@tt.test', now());

-- Every request made through the app told its customer once, and nobody else.
SELECT public.t_assert((SELECT count(*) > 0 AND bool_and(n.c = 1) FROM (SELECT b.id, (SELECT count(*) FROM public.notifications x WHERE x.event = 'booking.received' AND x.entity_id = b.id AND x.user_id = b.customer_id) AS c
  FROM public.bookings b JOIN public.audit_logs l ON l.entity_id = b.id AND l.action = 'booking.created' WHERE b.flow = 2) n), 'each booking is confirmed to its customer once');
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.notifications x JOIN public.bookings b ON b.id = x.entity_id WHERE x.event = 'booking.received' AND x.user_id <> b.customer_id), 'nobody else gets it');

-- Rating reminder: once, a day later, only if not rated.
SELECT id AS job, customer_id AS cus, pro_id AS pro FROM public.bookings WHERE flow = 2 AND status = 'closed' AND pro_id IS NOT NULL ORDER BY created_at LIMIT 1 \gset
DELETE FROM public.reviews WHERE booking_id = :'job';
UPDATE public.bookings SET closed_at = now() - interval '2 hours' WHERE id = :'job';
SELECT public.tt_sweep_jobs();
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.notifications WHERE event = 'rating.reminder' AND entity_id = :'job'), 'no reminder on the same day');
UPDATE public.bookings SET closed_at = now() - interval '25 hours' WHERE id = :'job';
SELECT public.tt_sweep_jobs(); SELECT public.tt_sweep_jobs();
SELECT public.t_assert((SELECT count(*) = 1 AND bool_and(user_id = :'cus') FROM public.notifications WHERE event = 'rating.reminder' AND entity_id = :'job'), 'one reminder, to the customer');
DELETE FROM public.notifications WHERE event = 'rating.reminder';
INSERT INTO public.reviews(booking_id, pro_id, rating, created_by) VALUES (:'job', :'pro', 5, :'cus');
SELECT public.tt_sweep_jobs();
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.notifications WHERE event = 'rating.reminder' AND entity_id = :'job'), 'nobody who rated is reminded');

-- Email only when the app and the phone did not do it.
UPDATE public.notification_delivery_logs SET status = 'skipped' WHERE status = 'queued';
UPDATE public.notification_delivery_logs SET updated_at = now() - interval '2 days' WHERE channel = 'email';
SELECT public.tt_notify(:a, 'f.' || k, k, 'x', CASE k WHEN 'admin' THEN '/admin/x' ELSE '/app/x' END, NULL, NULL, 'f:' || k) FROM unnest(ARRAY['admin', 'read', 'phone', 'old', 'wanted', 'second']) k;
SET ROLE service_role;
SELECT public.t_assert((SELECT count(*) FROM public.tt_claim_email_batch(50)) = 0, 'no email in the first ten minutes');
RESET ROLE;
UPDATE public.notification_delivery_logs SET next_attempt_at = now() WHERE channel = 'email' AND status = 'queued';
UPDATE public.notifications SET read_at = now() WHERE event = 'f.read';
UPDATE public.notifications SET created_at = now() - interval '2 days' WHERE event = 'f.old';
INSERT INTO public.notification_delivery_logs(notification_id, channel, status) SELECT id, 'push', 'sent' FROM public.notifications WHERE event = 'f.phone';
UPDATE public.alert_worker SET email_daily_limit = 2;
SET ROLE service_role;
SELECT public.t_assert((SELECT string_agg(title, ',' ORDER BY title) FROM public.tt_claim_email_batch(50)) = 'second,wanted', 'only what was missed, customers first, inside the limit');
SELECT public.t_assert((SELECT count(*) FROM public.tt_claim_email_batch(50)) = 0, 'the daily limit holds');
RESET ROLE;
SELECT public.t_assert((SELECT string_agg(d.error, '|' ORDER BY n.event) FROM public.notification_delivery_logs d JOIN public.notifications n ON n.id = d.notification_id WHERE d.channel = 'email' AND d.status = 'skipped' AND n.event LIKE 'f.%')
  = 'out of date|already shown on their phone|already read in the app', 'the reason is kept');
SELECT public.t_assert((SELECT d.status = 'queued' FROM public.notification_delivery_logs d JOIN public.notifications n ON n.id = d.notification_id WHERE d.channel = 'email' AND n.event = 'f.admin'), 'the rest waits for tomorrow');
-- Trying the same email again uses up the limit too.
UPDATE public.alert_worker SET email_daily_limit = 5;
UPDATE public.notification_delivery_logs d SET attempts = 4 FROM public.notifications n WHERE n.id = d.notification_id AND d.channel = 'email' AND n.event = 'f.wanted';
SELECT public.t_assert(public.tt_email_left() = 0, 'four tries and one make five');
UPDATE public.alert_worker SET email_daily_limit = 80;

-- The website's address and token stay private. Without pg_net nothing is called.
SELECT public.t_assert(NOT public.tt_wake_alerts(), 'no address: nothing to wake');
SELECT public.t_assert((SELECT length(token) = 64 FROM public.alert_worker), 'a long token');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :a, false);
SELECT public.t_expect('SELECT token FROM public.alert_worker', '42501', 'a user reads the token');
SELECT public.t_expect('UPDATE public.alert_worker SET url = ''https://evil.test''', '42501', 'a user redirects the alerts');
SELECT public.t_expect('SELECT public.tt_wake_alerts()', '42501', 'a user wakes the site');
SELECT public.t_expect('SELECT public.tt_email_left()', '42501', 'a user reads the limit');

-- Each person sees and marks only their own alerts, and can't write any.
SELECT public.t_assert((SELECT count(*) = 6 AND bool_and(user_id = :a) FROM public.notifications), 'only my alerts');
SELECT set_config('request.jwt.claim.sub', :b, false);
SELECT public.t_assert((SELECT count(*) FROM public.notifications) = 0, 'nothing of anybody else''s');
UPDATE public.notifications SET read_at = now();
SELECT public.t_expect(format('INSERT INTO public.notifications(user_id, event, title, body) VALUES (%L, ''x'', ''x'', ''x'')', :a), '42501', 'a user writes an alert');
SELECT public.t_expect('UPDATE public.notifications SET title = ''x''', '42501', 'a user changes an alert');
RESET ROLE;
SELECT public.t_assert((SELECT count(*) FROM public.notifications WHERE user_id = :a AND read_at IS NULL) = 5, 'nobody marks another person''s alerts');
SELECT set_config('request.jwt.claim.sub', '', false);
