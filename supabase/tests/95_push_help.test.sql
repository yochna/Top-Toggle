-- Phone alerts and "talk to a person" (20261231001000).
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set adm '''10000000-0000-0000-0000-000000000001'''
\set a '''95000000-0000-0000-0000-000000000001'''
\set b '''95000000-0000-0000-0000-000000000002'''
\set key '''BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'''
\set sec '''AAAAAAAAAAAAAAAAAAAAAA'''
\set ep '''https://fcm.googleapis.com/fcm/send/one'''
INSERT INTO auth.users(id, email, email_confirmed_at, raw_user_meta_data) VALUES (:a, 'p1@tt.test', now(), '{"full_name":"Push One"}'), (:b, 'p2@tt.test', now(), '{}');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :a, false);
SELECT public.save_push_subscription(:ep, :key, :sec);
SELECT public.t_expect('SELECT * FROM public.push_subscriptions', '42501', 'user reads devices');
SELECT public.t_expect('SELECT * FROM public.push_keys', '42501', 'user reads the push key');
SELECT public.t_expect('SELECT * FROM public.tt_claim_push_batch(5)', '42501', 'user takes the push queue');
SELECT public.t_expect('SELECT * FROM public.help_requests', '42501', 'user reads help requests');
-- Our server posts to this address, so nothing but a browser's push service is taken.
SELECT public.t_expect(format('SELECT public.save_push_subscription(%L, %L, %L)', u, :key, :sec), 'P0001', u)
FROM unnest(ARRAY['http://fcm.googleapis.com/x', 'https://169.254.169.254/latest', 'https://evil.test/', 'https://fcm.googleapis.com.evil.test/x', 'https://fcm.googleapis.com@evil.test/', 'https://a.b.notify.windows.com/x']) u;
RESET ROLE;
-- People aren't alerted about what they do themselves, so act as nobody here.
SELECT set_config('request.jwt.claim.sub', '', false);

SELECT public.tt_notify(:a, 'test.one', 'Hello', 'Body', '/app', NULL, NULL, 'p:1');
SELECT public.tt_notify(:b, 'test.one', 'Hello', 'Body', '/app', NULL, NULL, 'p:1');
SELECT public.t_assert((SELECT count(*) FROM public.notification_delivery_logs d JOIN public.notifications n ON n.id = d.notification_id WHERE d.channel = 'push' AND n.dedupe_key = 'p:1') = 1, 'only people with a device are queued');
SELECT public.t_assert((SELECT count(*) = 1 AND min(jsonb_array_length(devices)) = 1 FROM public.tt_claim_push_batch(5)), 'claimed with its device');
SELECT public.t_assert((SELECT count(*) = 0 FROM public.tt_claim_push_batch(5)), 'not handed out twice');

-- Stale, read or already-taken alerts are dropped, not sent late.
SELECT public.tt_notify(:a, 'test.old', 'Old', 'Body', '/app', NULL, NULL, 'p:2');
UPDATE public.notifications SET created_at = now() - interval '2 hours' WHERE dedupe_key = 'p:2';
SELECT public.tt_notify(:a, 'test.read', 'Read', 'Body', '/app', NULL, NULL, 'p:3');
UPDATE public.notifications SET read_at = now() WHERE dedupe_key = 'p:3' AND user_id = :a;
SELECT public.tt_notify(:a, 'job.available', 'Gone', 'Body', '/pro/pool', 'bookings', gen_random_uuid(), 'p:4');
SELECT public.t_assert((SELECT count(*) = 0 FROM public.tt_claim_push_batch(5)), 'out-of-date alerts are not sent');

-- Somebody else signs in on the same phone: it stops getting the first person's alerts.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :b, false);
SELECT public.save_push_subscription(:ep, :key, :sec);
RESET ROLE;
SELECT public.t_assert((SELECT count(*) = 1 AND bool_and(user_id = :b) FROM public.push_subscriptions WHERE endpoint = :ep), 'a phone belongs to one person');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :a, false);
SELECT public.remove_push_subscription(:ep);
RESET ROLE;
SELECT public.t_assert((SELECT count(*) = 1 FROM public.push_subscriptions WHERE endpoint = :ep), 'nobody can remove another person''s phone');

-- Asking for a person reaches staff, up to five times a day.
SET ROLE authenticated;
SELECT public.t_expect('SELECT public.ask_for_person(''  '')', 'P0001', 'empty message');
SELECT public.ask_for_person('My tap still leaks');
RESET ROLE;
SELECT public.t_assert((SELECT count(*) = 1 AND bool_and(body LIKE 'My tap still leaks%' AND title LIKE 'Push One%') FROM public.notifications WHERE event = 'help.requested' AND user_id = :adm), 'staff are told');
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.notifications WHERE event = 'help.requested' AND user_id IN (:a, :b)), 'customers are not');
SET ROLE authenticated;
SELECT public.ask_for_person('again ' || i) FROM generate_series(1, 4) i;
SELECT public.t_expect('SELECT public.ask_for_person(''sixth'')', 'P0001', 'daily limit');
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.t_expect('SELECT public.ask_for_person(''x'')', '42501', 'signed out');
RESET ROLE;
SET ROLE anon;
SELECT public.t_expect('SELECT public.ask_for_person(''x'')', '42501', 'anonymous');
SELECT public.t_expect(format('SELECT public.save_push_subscription(%L, %L, %L)', :ep, :key, :sec), '42501', 'anonymous device');
RESET ROLE;
