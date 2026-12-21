-- Phase 5: email queue and reports. Reuses the 'PAY' society from 40_*.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

\set padm  '''00000000-0000-0000-0000-0000000000f1'''
\set pres  '''00000000-0000-0000-0000-0000000000f2'''
\set pdesk '''00000000-0000-0000-0000-0000000000f5'''
SELECT id AS soc FROM public.societies WHERE code = 'PAY' \gset
SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today \gset

-- Every notification so far queued exactly one email.
SELECT tests.assert((SELECT count(*) FROM public.notifications n WHERE n.society_id = :'soc')
  = (SELECT count(*) FROM public.notification_delivery_logs d JOIN public.notifications n ON n.id = d.notification_id WHERE n.society_id = :'soc' AND d.channel = 'email'),
  'one email delivery per notification');
SELECT tests.assert((SELECT count(*) FROM public.notification_delivery_logs WHERE status = 'queued') > 0, 'emails queued');

-- Opt-out is honoured.
INSERT INTO public.notification_preferences(user_id, channel, event, enabled) VALUES (:pres, 'email', '*', false);
INSERT INTO public.notifications(society_id, user_id, event, title, body, dedupe_key) VALUES (:'soc', :pres, 'test', 'T', 'B', 'optout-test') RETURNING id AS nid \gset
SELECT tests.assert((SELECT status FROM public.notification_delivery_logs WHERE notification_id = :'nid') = 'skipped', 'opted-out user is skipped');

-- Only the service role can run the worker functions.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :padm, false);
DO $$ BEGIN
  PERFORM * FROM public.tt_claim_email_batch(5);
  RAISE EXCEPTION 'ASSERTION FAILED: user claimed email batch';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  PERFORM 1 FROM public.notification_delivery_logs LIMIT 1;
  RAISE EXCEPTION 'ASSERTION FAILED: user read delivery logs';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;

SET ROLE service_role;
CREATE TEMP TABLE claimed AS SELECT * FROM public.tt_claim_email_batch(3);
CREATE TEMP TABLE reclaimed AS SELECT * FROM public.tt_claim_email_batch(500);
RESET ROLE;
SELECT tests.assert((SELECT count(*) FROM claimed) = 3 AND (SELECT bool_and(to_email IS NOT NULL AND title IS NOT NULL) FROM claimed), 'worker claims a batch with addresses');
SELECT tests.assert((SELECT count(*) FROM reclaimed WHERE delivery_id IN (SELECT delivery_id FROM claimed)) = 0, 'claimed rows are leased');
SELECT delivery_id AS d1 FROM claimed LIMIT 1 \gset
SELECT delivery_id AS d2 FROM claimed OFFSET 1 LIMIT 1 \gset
SET ROLE service_role;
SELECT public.tt_finish_delivery(:'d1', 'sent', 'resend', 'msg_1', NULL);
SELECT public.tt_finish_delivery(:'d2', 'failed', 'resend', NULL, 'timeout');
RESET ROLE;
SELECT tests.assert((SELECT status = 'sent' AND provider_message_id = 'msg_1' FROM public.notification_delivery_logs WHERE id = :'d1'), 'sent recorded');
SELECT tests.assert((SELECT status = 'queued' AND attempts = 1 AND next_attempt_at > now() FROM public.notification_delivery_logs WHERE id = :'d2'), 'failure retried with backoff');
UPDATE public.notification_delivery_logs SET attempts = 5 WHERE id = :'d2';
SET ROLE service_role;
SELECT public.tt_finish_delivery(:'d2', 'failed', 'resend', NULL, 'bounced');
RESET ROLE;
SELECT tests.assert((SELECT status FROM public.notification_delivery_logs WHERE id = :'d2') = 'failed', 'gives up after 5 attempts');

-- Stats and reports: permission-gated.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :padm, false);
SELECT tests.assert((SELECT sum(total) FROM public.email_delivery_stats(:'soc', 7)) > 0, 'admin sees delivery stats');
SELECT public.report_summary(:'soc', :'today'::date - 6, :'today'::date) AS rep \gset
SELECT tests.assert((:'rep'::jsonb #>> '{totals,created}')::int = 2, 'report counts booking + revisit');
SELECT tests.assert((:'rep'::jsonb #>> '{totals,completed}')::int = 1, 'report counts completion');
SELECT tests.assert((:'rep'::jsonb #>> '{totals,avg_rating}')::numeric = 2, 'report rating');
SELECT tests.assert((:'rep'::jsonb #>> '{totals,complaints_opened}')::int = 1, 'report complaints');
SELECT tests.assert((:'rep'::jsonb #>> '{money,collected}')::numeric = 449, 'collected excludes voided entries');
SELECT tests.assert((:'rep'::jsonb #>> '{money,refunded}')::numeric = 100, 'refunds reported');
SELECT tests.assert(jsonb_array_length(:'rep'::jsonb -> 'per_day') = 7, 'one row per day');
SELECT tests.assert((:'rep'::jsonb #>> '{technicians,0,completed}')::int = 1, 'technician performance');
DO $$ BEGIN
  PERFORM public.report_summary((SELECT id FROM public.societies WHERE code = 'PAY'), current_date - 400, current_date);
  RAISE EXCEPTION 'ASSERTION FAILED: >1 year range';
EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'ASSERTION%' THEN RAISE; END IF; END $$;
SELECT set_config('request.jwt.claim.sub', :pdesk, false);
DO $$ BEGIN
  PERFORM public.report_summary((SELECT id FROM public.societies WHERE code = 'PAY'), current_date - 6, current_date);
  RAISE EXCEPTION 'ASSERTION FAILED: helpdesk read reports';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT set_config('request.jwt.claim.sub', :pres, false);
DO $$ BEGIN
  PERFORM * FROM public.email_delivery_stats((SELECT id FROM public.societies WHERE code = 'PAY'), 7);
  RAISE EXCEPTION 'ASSERTION FAILED: resident read delivery stats';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;

\echo '  email & reports: OK'
