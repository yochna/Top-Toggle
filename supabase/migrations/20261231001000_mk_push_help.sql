-- Phone alerts (web push) and "talk to a person" from the help chat.
-- Additive: two new tables, new functions and one trigger. No rows change.
-- The app works with or without this file; both features stay off until it runs.

-- ---------------------------------------------------------------------------
-- 1. Devices that asked for alerts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE CHECK (length(endpoint) <= 1000),
  p256dh text NOT NULL CHECK (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text NOT NULL CHECK (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Our server posts to this address, so only the browsers' own push services are allowed.
  CONSTRAINT push_known_service CHECK (endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/')
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON public.push_subscriptions(user_id);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO service_role;

-- The key pair that identifies this site to push services. The app makes it on
-- first use; only the service role can read it.
CREATE TABLE IF NOT EXISTS public.push_keys (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  public_key text NOT NULL,
  private_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.push_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.push_keys TO service_role;

-- A shared phone belongs to whoever signed in last, so the row moves to them.
CREATE OR REPLACE FUNCTION public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.push_subscriptions(user_id, endpoint, p256dh, auth) VALUES (auth.uid(), p_endpoint, p_p256dh, p_auth)
  ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- Ten devices is plenty; the oldest go first.
  DELETE FROM public.push_subscriptions s WHERE s.user_id = auth.uid() AND s.id NOT IN (
    SELECT x.id FROM public.push_subscriptions x WHERE x.user_id = auth.uid() ORDER BY x.created_at DESC LIMIT 10);
EXCEPTION WHEN check_violation THEN
  RAISE EXCEPTION 'This browser''s alerts aren''t supported.' USING ERRCODE = 'P0001';
END $$;

CREATE OR REPLACE FUNCTION public.remove_push_subscription(p_endpoint text)
 RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $$ DELETE FROM public.push_subscriptions WHERE endpoint = p_endpoint AND user_id = auth.uid(); $$;

-- ---------------------------------------------------------------------------
-- 2. Queue and hand out alerts, next to the email queue
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_queue_push()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.push_subscriptions WHERE user_id = NEW.user_id) THEN
    INSERT INTO public.notification_delivery_logs(notification_id, channel) VALUES (NEW.id, 'push')
    ON CONFLICT (notification_id, channel) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_notifications_queue_push ON public.notifications;
CREATE TRIGGER trg_notifications_queue_push AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.tt_queue_push();

CREATE OR REPLACE FUNCTION public.tt_claim_push_batch(p_limit integer DEFAULT 20)
 RETURNS TABLE(delivery_id uuid, event text, title text, body text, link text, devices jsonb)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  -- An alert is about now. After an hour, or once read, or once a new job has gone, it only misleads.
  UPDATE public.notification_delivery_logs d SET status = 'skipped', error = 'out of date', updated_at = now()
  FROM public.notifications n
  WHERE n.id = d.notification_id AND d.channel = 'push' AND d.status = 'queued' AND d.next_attempt_at <= now()
    AND (n.created_at < now() - interval '1 hour' OR n.read_at IS NOT NULL OR d.attempts >= 5
      OR (n.event = 'job.available' AND NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = n.entity_id AND b.status = 'open')));
  RETURN QUERY
  WITH picked AS (
    SELECT d.id FROM public.notification_delivery_logs d
    WHERE d.channel = 'push' AND d.status = 'queued' AND d.next_attempt_at <= now()
    ORDER BY d.next_attempt_at LIMIT greatest(1, least(p_limit, 100))
    FOR UPDATE SKIP LOCKED
  ), upd AS (
    UPDATE public.notification_delivery_logs d SET attempts = d.attempts + 1, next_attempt_at = now() + interval '2 minutes', updated_at = now()
    FROM picked WHERE d.id = picked.id RETURNING d.id, d.notification_id
  )
  SELECT upd.id, n.event, n.title, n.body, n.link,
    coalesce((SELECT jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)) FROM public.push_subscriptions s WHERE s.user_id = n.user_id), '[]'::jsonb)
  FROM upd JOIN public.notifications n ON n.id = upd.notification_id;
END $$;

-- ---------------------------------------------------------------------------
-- 3. A customer asks for a person
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.help_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_help_requests_user ON public.help_requests(user_id, created_at DESC);
ALTER TABLE public.help_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.help_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.help_requests TO service_role;

CREATE OR REPLACE FUNCTION public.ask_for_person(p_message text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_id uuid; v_who text; v_contact text; b record; v_text text := left(btrim(coalesce(p_message, '')), 500);
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501'; END IF;
  IF v_text = '' THEN RAISE EXCEPTION 'Tell us what you need help with.' USING ERRCODE = 'P0001'; END IF;
  -- One request at a time per person, so two taps can't both pass the limit.
  PERFORM pg_advisory_xact_lock(hashtextextended('help:' || auth.uid()::text, 0));
  IF (SELECT count(*) FROM public.help_requests WHERE user_id = auth.uid() AND created_at > now() - interval '1 day') >= 5 THEN
    RAISE EXCEPTION 'Our team already has your messages from today and will get back to you.' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(p.full_name, 'A customer'), coalesce(p.phone, p.email::text) INTO v_who, v_contact FROM public.profiles p WHERE p.id = auth.uid();
  SELECT id, reference, address->>'contact_phone' AS phone INTO b FROM public.bookings
  WHERE customer_id = auth.uid() ORDER BY (status NOT IN ('closed', 'cancelled')) DESC, created_at DESC LIMIT 1;
  INSERT INTO public.help_requests(user_id, booking_id, message) VALUES (auth.uid(), b.id, v_text) RETURNING id INTO v_id;
  PERFORM public.tt_alert_staff('complaints.manage', 'help.requested', v_who || ' wants to talk to a person',
    concat_ws(' ', v_text, '(' || concat_ws(', ', b.reference, coalesce(b.phone, v_contact)) || ')'),
    CASE WHEN b.id IS NULL THEN '/admin/customers' ELSE '/admin/jobs/' || b.id END, 'help_requests', v_id, 'help:' || v_id);
END $$;

REVOKE ALL ON FUNCTION public.tt_queue_push(), public.tt_claim_push_batch(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tt_claim_push_batch(integer) TO service_role;
REVOKE ALL ON FUNCTION public.save_push_subscription(text, text, text), public.remove_push_subscription(text), public.ask_for_person(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_push_subscription(text, text, text), public.remove_push_subscription(text), public.ask_for_person(text) TO authenticated, service_role;
