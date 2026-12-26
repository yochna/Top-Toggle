-- Alerts that cost nothing to run.
--
-- 1. The customer gets a confirmation when they book, and one reminder to rate.
-- 2. The database wakes the website when an alert is waiting, so a phone alert
--    raised by the timer doesn't wait for somebody to open the site. pg_cron and
--    pg_net are part of every Supabase plan.
-- 3. Email is a fallback inside a free daily limit: it goes out only when the
--    person has neither read the alert nor had it on their phone.
-- Nothing here changes a booking, a payment or who may see what.

CREATE FUNCTION public.tt_patch(p_fn regproc, VARIADIC p_pairs text[]) RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v text := pg_get_functiondef(p_fn); i integer;
BEGIN
  FOR i IN 1 .. cardinality(p_pairs) BY 2 LOOP
    IF position(p_pairs[i] IN v) = 0 THEN RAISE EXCEPTION '% does not contain: %', p_fn, p_pairs[i]; END IF;
    v := replace(v, p_pairs[i], p_pairs[i + 1]);
  END LOOP;
  EXECUTE v;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Two alerts that were missing
-- ---------------------------------------------------------------------------
-- tt_notify never tells people about their own actions; this one is a receipt.
SELECT public.tt_patch('public.create_booking', '  v_pros := public.tt_request_assignment(b.id);',
  '  INSERT INTO public.notifications(user_id, event, title, body, link, entity, entity_id, dedupe_key)
  VALUES (b.customer_id, ''booking.received'', v_ref || '': we have your request'',
    CASE WHEN v_urgent THEN ''Urgent visit. '' ELSE public.tt_fmt_when(b.preferred_start) || ''. '' END || ''Our team is checking it and will tell you here.'' || CASE WHEN v_fee > 0 THEN '' You pay only after it is approved.'' ELSE '''' END,
    ''/app/jobs/'' || b.id, ''bookings'', b.id, ''booking.received:'' || b.id)
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
  v_pros := public.tt_request_assignment(b.id);');

-- Once, a day after the visit. Older visits are left alone.
SELECT public.tt_patch('public.tt_sweep_jobs', '  PERFORM public.tt_sweep_visit_fees();',
  '  PERFORM public.tt_notify(x.customer_id, ''rating.reminder'', x.reference || '': how was your visit?'', ''Rate your Pro. It takes a few seconds.'', ''/app/jobs/'' || x.id, ''bookings'', x.id, ''rating.reminder:'' || x.id)
  FROM public.bookings x WHERE x.status = ''closed'' AND x.flow = 2 AND x.pro_id IS NOT NULL AND x.closed_at BETWEEN now() - interval ''7 days'' AND now() - interval ''1 day''
    AND NOT EXISTS (SELECT 1 FROM public.reviews rv WHERE rv.booking_id = x.id)
    AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = x.customer_id AND n.dedupe_key = ''rating.reminder:'' || x.id);
  PERFORM public.tt_sweep_visit_fees();');
DROP FUNCTION public.tt_patch(regproc, text[]);

-- ---------------------------------------------------------------------------
-- 2. The database wakes the website
-- ---------------------------------------------------------------------------
-- The live website writes its own address and whether email is set up. The token
-- is made here and never leaves the database and the server.
CREATE TABLE public.alert_worker (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  token text NOT NULL DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  url text CHECK (url ~ '^https?://[^\s]+$'),
  email_on boolean NOT NULL DEFAULT false,
  email_daily_limit integer NOT NULL DEFAULT 80 CHECK (email_daily_limit >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.alert_worker ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.alert_worker FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.alert_worker TO service_role;
INSERT INTO public.alert_worker DEFAULT VALUES;

-- How many more emails fit in the last 24 hours' limit. Every try counts, so a failing email can't use more than its share.
CREATE FUNCTION public.tt_email_left() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT greatest(0, w.email_daily_limit - (SELECT coalesce(sum(d.attempts), 0) FROM public.notification_delivery_logs d
    WHERE d.channel = 'email' AND d.attempts > 0 AND d.status <> 'pending_integration' AND d.updated_at > now() - interval '24 hours')::integer)
  FROM public.alert_worker w;
$$;

CREATE FUNCTION public.tt_wake_alerts() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE w public.alert_worker%ROWTYPE;
BEGIN
  SELECT * INTO w FROM public.alert_worker;
  IF w.url IS NULL OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.notification_delivery_logs d WHERE d.channel = 'push' AND d.status = 'queued' AND d.next_attempt_at <= now())
     AND NOT (w.email_on AND public.tt_email_left() > 0
       AND EXISTS (SELECT 1 FROM public.notification_delivery_logs d WHERE d.channel = 'email' AND d.status = 'queued' AND d.next_attempt_at <= now())) THEN RETURN false; END IF;
  EXECUTE 'SELECT net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 20000)'
    USING w.url || '/api/alerts/deliver', jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || w.token);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.tt_email_left(), public.tt_wake_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tt_email_left(), public.tt_wake_alerts() TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Email as a fallback
-- ---------------------------------------------------------------------------
-- Ten minutes for the app or the phone to do the job first.
CREATE OR REPLACE FUNCTION public.tt_queue_email() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_email text; v_off boolean;
BEGIN
  SELECT coalesce(p.email::text, u.email) INTO v_email
  FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id WHERE u.id = NEW.user_id;
  SELECT EXISTS (
    SELECT 1 FROM public.notification_preferences np
    WHERE np.user_id = NEW.user_id AND np.channel = 'email' AND np.event IN ('*', NEW.event) AND NOT np.enabled
  ) INTO v_off;
  INSERT INTO public.notification_delivery_logs(notification_id, channel, status, error, next_attempt_at)
  VALUES (NEW.id, 'email',
    CASE WHEN v_email IS NULL OR v_off THEN 'skipped' ELSE 'queued' END::public.delivery_status,
    CASE WHEN v_email IS NULL THEN 'no email address' WHEN v_off THEN 'turned off by user' END, now() + interval '10 minutes')
  ON CONFLICT (notification_id, channel) DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.tt_claim_email_batch(p_limit integer DEFAULT 50)
 RETURNS TABLE(delivery_id uuid, attempts integer, to_email text, to_name text, title text, body text, link text, business_name text)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_left integer;
BEGIN
  -- One worker at a time here, so together they can't go over the limit.
  PERFORM pg_advisory_xact_lock(hashtextextended('tt_email_limit', 0));
  -- A worker that died mid-send leaves its row queued. After five tries it is a failure staff can see.
  UPDATE public.notification_delivery_logs d SET status = 'failed', error = coalesce(d.error, 'gave up after 5 tries'), updated_at = now()
  WHERE d.channel = 'email' AND d.status = 'queued' AND d.attempts >= 5 AND d.next_attempt_at <= now();
  UPDATE public.notification_delivery_logs d SET status = 'skipped', error = 'turned off by user', updated_at = now()
  FROM public.notifications n JOIN public.notification_preferences np ON np.user_id = n.user_id
  WHERE n.id = d.notification_id AND d.channel = 'email' AND d.status = 'queued' AND d.next_attempt_at <= now()
    AND np.channel = 'email' AND np.event IN ('*', n.event) AND NOT np.enabled;
  -- Already seen, or too old to help. Also stops a backlog going out on the day email is switched on.
  UPDATE public.notification_delivery_logs d SET status = 'skipped', updated_at = now(),
    error = CASE WHEN n.read_at IS NOT NULL THEN 'already read in the app' WHEN n.created_at < now() - interval '1 day' THEN 'out of date' ELSE 'already shown on their phone' END
  FROM public.notifications n
  WHERE n.id = d.notification_id AND d.channel = 'email' AND d.status = 'queued' AND d.next_attempt_at <= now()
    AND (n.read_at IS NOT NULL OR n.created_at < now() - interval '1 day'
      OR EXISTS (SELECT 1 FROM public.notification_delivery_logs p WHERE p.notification_id = n.id AND p.channel = 'push' AND p.status = 'sent'));
  v_left := least(greatest(1, least(p_limit, 200)), public.tt_email_left());
  IF v_left <= 0 THEN RETURN; END IF;
  RETURN QUERY
  WITH picked AS (
    -- Customers and Pros before our own team, who have the dashboard.
    SELECT d.id FROM public.notification_delivery_logs d JOIN public.notifications n ON n.id = d.notification_id
    WHERE d.channel = 'email' AND d.status = 'queued' AND d.next_attempt_at <= now()
    ORDER BY (coalesce(n.link, '') LIKE '/admin%'), d.next_attempt_at
    LIMIT v_left
    FOR UPDATE OF d SKIP LOCKED
  ), upd AS (
    UPDATE public.notification_delivery_logs d
       SET attempts = d.attempts + 1, next_attempt_at = now() + interval '10 minutes', updated_at = now()
      FROM picked WHERE d.id = picked.id
    RETURNING d.id, d.attempts, d.notification_id
  )
  SELECT upd.id, upd.attempts, coalesce(p.email::text, u.email), p.full_name, n.title, n.body, n.link, s.business_name
  FROM upd
  JOIN public.notifications n ON n.id = upd.notification_id
  JOIN auth.users u ON u.id = n.user_id
  LEFT JOIN public.profiles p ON p.id = n.user_id
  CROSS JOIN public.app_settings s;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Timers. Skipped where the extensions aren't available (plain Postgres test runs).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_net') THEN
    EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('tt-wake-alerts', '* * * * *', 'SELECT public.tt_wake_alerts()');
    -- The timer's own log would otherwise fill the free 500 MB in the end.
    PERFORM cron.schedule('tt-clean-timer-log', '20 21 * * *', 'DELETE FROM cron.job_run_details WHERE end_time < now() - interval ''3 days''');
  END IF;
END $$;
