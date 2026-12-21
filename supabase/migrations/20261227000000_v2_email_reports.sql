-- =============================================================================
-- Tap & Toggle v2 — Phase 5: email delivery queue and reporting.
--
-- Email: every in-app notification queues one email delivery row. A server
-- worker (/api/cron/notifications, service role) claims queued rows and sends
-- them through Resend. Without RESEND_API_KEY the worker marks rows
-- 'pending_integration' — nothing is reported as sent that was not sent.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Queue an email for each new notification
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_queue_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email text;
  v_off boolean;
BEGIN
  SELECT coalesce(p.email::text, u.email) INTO v_email
  FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id WHERE u.id = NEW.user_id;
  SELECT EXISTS (
    SELECT 1 FROM public.notification_preferences np
    WHERE np.user_id = NEW.user_id AND np.channel = 'email' AND np.event IN ('*', NEW.event) AND NOT np.enabled
  ) INTO v_off;
  INSERT INTO public.notification_delivery_logs(notification_id, channel, status, error)
  VALUES (NEW.id, 'email',
    CASE WHEN v_email IS NULL OR v_off THEN 'skipped' ELSE 'queued' END::public.delivery_status,
    CASE WHEN v_email IS NULL THEN 'no email address' WHEN v_off THEN 'turned off by user' END)
  ON CONFLICT (notification_id, channel) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_notifications_queue_email ON public.notifications;
CREATE TRIGGER trg_notifications_queue_email AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.tt_queue_email();

-- Worker: claim up to p_limit queued emails (skip-locked, so parallel runs
-- never double-send). Claimed rows get attempts+1 and a lease of 10 minutes.
CREATE OR REPLACE FUNCTION public.tt_claim_email_batch(p_limit integer DEFAULT 50)
RETURNS TABLE (delivery_id uuid, attempts integer, to_email text, to_name text, title text, body text, link text, society_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT d.id FROM public.notification_delivery_logs d
    WHERE d.channel = 'email' AND d.status = 'queued' AND d.next_attempt_at <= now()
    ORDER BY d.next_attempt_at
    LIMIT greatest(1, least(p_limit, 200))
    FOR UPDATE SKIP LOCKED
  ), upd AS (
    UPDATE public.notification_delivery_logs d
       SET attempts = d.attempts + 1, next_attempt_at = now() + interval '10 minutes', updated_at = now()
      FROM picked WHERE d.id = picked.id
    RETURNING d.id, d.attempts, d.notification_id
  )
  SELECT upd.id, upd.attempts, coalesce(p.email::text, u.email), p.full_name, n.title, n.body, n.link, s.name
  FROM upd
  JOIN public.notifications n ON n.id = upd.notification_id
  JOIN auth.users u ON u.id = n.user_id
  LEFT JOIN public.profiles p ON p.id = n.user_id
  LEFT JOIN public.societies s ON s.id = n.society_id;
END $$;
REVOKE ALL ON FUNCTION public.tt_claim_email_batch(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tt_claim_email_batch(integer) TO service_role;

-- Worker: record the outcome. A failed attempt is retried with backoff up to 5 times.
CREATE OR REPLACE FUNCTION public.tt_finish_delivery(p_id uuid, p_status public.delivery_status, p_provider text, p_message_id text, p_error text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.notification_delivery_logs d SET
    status = CASE WHEN p_status = 'failed' AND d.attempts < 5 THEN 'queued'::public.delivery_status ELSE p_status END,
    next_attempt_at = CASE WHEN p_status = 'failed' AND d.attempts < 5 THEN now() + make_interval(mins => (2 ^ d.attempts)::int) ELSE d.next_attempt_at END,
    provider = p_provider, provider_message_id = p_message_id, error = left(p_error, 500), updated_at = now()
  WHERE d.id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.tt_finish_delivery(uuid, public.delivery_status, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tt_finish_delivery(uuid, public.delivery_status, text, text, text) TO service_role;

-- Delivery counts for a society over the last p_days (shown in Settings).
CREATE OR REPLACE FUNCTION public.email_delivery_stats(p_society_id uuid, p_days integer DEFAULT 7)
RETURNS TABLE (status public.delivery_status, total bigint, last_error text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_permission(p_society_id, 'society.manage') OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT d.status, count(*),
      (array_agg(d.error ORDER BY d.updated_at DESC) FILTER (WHERE d.error IS NOT NULL AND d.status IN ('failed', 'queued')))[1]
    FROM public.notification_delivery_logs d JOIN public.notifications n ON n.id = d.notification_id
    WHERE n.society_id = p_society_id AND d.channel = 'email' AND d.created_at > now() - make_interval(days => greatest(1, least(p_days, 90)))
    GROUP BY d.status;
END $$;
REVOKE ALL ON FUNCTION public.email_delivery_stats(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.email_delivery_stats(uuid, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------
-- One round trip for the reports page. Dates are local to the society.
-- Money figures are included only for callers with payments.view.
CREATE OR REPLACE FUNCTION public.report_summary(p_society_id uuid, p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tz text;
  v_start timestamptz;
  v_end timestamptz;
  v_money boolean := public.has_permission(p_society_id, 'payments.view');
  r jsonb;
BEGIN
  IF NOT public.has_permission(p_society_id, 'reports.view') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 366 THEN
    RAISE EXCEPTION 'Choose a date range of up to one year.' USING ERRCODE = 'P0001';
  END IF;
  SELECT timezone INTO v_tz FROM public.societies WHERE id = p_society_id;
  v_start := p_from::timestamp AT TIME ZONE v_tz;
  v_end := (p_to + 1)::timestamp AT TIME ZONE v_tz;

  WITH created AS (
    SELECT * FROM public.bookings WHERE society_id = p_society_id AND created_at >= v_start AND created_at < v_end
  ), done AS (
    SELECT * FROM public.bookings WHERE society_id = p_society_id AND completed_at >= v_start AND completed_at < v_end
  ), days AS (
    SELECT d::date AS day FROM generate_series(p_from, p_to, interval '1 day') d
  ), rv AS (
    SELECT * FROM public.reviews WHERE society_id = p_society_id AND created_at >= v_start AND created_at < v_end
  ), tx AS (
    SELECT * FROM public.payment_transactions WHERE society_id = p_society_id AND status = 'succeeded' AND paid_at >= v_start AND paid_at < v_end
  )
  SELECT jsonb_build_object(
    'range', jsonb_build_object('from', p_from, 'to', p_to, 'timezone', v_tz),
    'totals', jsonb_build_object(
      'created', (SELECT count(*) FROM created),
      'completed', (SELECT count(*) FROM done),
      'cancelled', (SELECT count(*) FROM public.bookings WHERE society_id = p_society_id AND cancelled_at >= v_start AND cancelled_at < v_end),
      'emergency', (SELECT count(*) FROM created WHERE priority = 'emergency'),
      'open_now', (SELECT count(*) FROM public.bookings WHERE society_id = p_society_id AND status NOT IN ('closed', 'cancelled')),
      'avg_hours_to_complete', (SELECT round(avg(extract(epoch FROM completed_at - created_at)) / 3600.0, 1) FROM done),
      'avg_rating', (SELECT round(avg(rating), 2) FROM rv),
      'ratings', (SELECT count(*) FROM rv),
      'complaints_opened', (SELECT count(*) FROM public.complaints WHERE society_id = p_society_id AND created_at >= v_start AND created_at < v_end),
      'complaints_resolved', (SELECT count(*) FROM public.complaints WHERE society_id = p_society_id AND resolved_at >= v_start AND resolved_at < v_end)
    ),
    'per_day', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'day', days.day,
        'created', (SELECT count(*) FROM created c WHERE (c.created_at AT TIME ZONE v_tz)::date = days.day),
        'completed', (SELECT count(*) FROM done c WHERE (c.completed_at AT TIME ZONE v_tz)::date = days.day),
        'collected', CASE WHEN v_money THEN (SELECT coalesce(sum(amount), 0) FROM tx WHERE (tx.paid_at AT TIME ZONE v_tz)::date = days.day) END
      ) ORDER BY days.day), '[]'::jsonb) FROM days),
    'by_category', (SELECT coalesce(jsonb_agg(x ORDER BY x.created DESC, x.name), '[]'::jsonb) FROM (
        SELECT sc.name, count(c.id) AS created, count(c.id) FILTER (WHERE c.status IN ('work_completed', 'closed')) AS completed
        FROM created c JOIN public.service_categories sc ON sc.id = c.category_id GROUP BY sc.name) x),
    'by_status', (SELECT coalesce(jsonb_agg(x ORDER BY x.total DESC), '[]'::jsonb) FROM (
        SELECT status, count(*) AS total FROM created GROUP BY status) x),
    'technicians', (SELECT coalesce(jsonb_agg(x ORDER BY x.completed DESC, x.name), '[]'::jsonb) FROM (
        SELECT t.id, t.full_name AS name, t.is_active AS active,
          (SELECT count(*) FROM public.booking_assignments a WHERE a.technician_id = t.id AND a.created_at >= v_start AND a.created_at < v_end AND a.status <> 'cancelled') AS assigned,
          (SELECT count(*) FROM public.booking_assignments a WHERE a.technician_id = t.id AND a.created_at >= v_start AND a.created_at < v_end AND a.status = 'rejected') AS declined,
          (SELECT count(*) FROM done d WHERE d.technician_id = t.id) AS completed,
          (SELECT round(avg(extract(epoch FROM d.completed_at - d.created_at)) / 3600.0, 1) FROM done d WHERE d.technician_id = t.id) AS avg_hours,
          (SELECT round(avg(rating), 2) FROM rv WHERE rv.technician_id = t.id) AS avg_rating,
          (SELECT count(*) FROM rv WHERE rv.technician_id = t.id) AS ratings,
          (SELECT count(*) FROM public.complaints c WHERE c.technician_id = t.id AND c.created_at >= v_start AND c.created_at < v_end) AS complaints
        FROM public.technicians t WHERE t.society_id = p_society_id AND t.deleted_at IS NULL) x
        WHERE x.active OR x.assigned > 0 OR x.completed > 0),
    'money', CASE WHEN v_money THEN jsonb_build_object(
      'collected', (SELECT coalesce(sum(amount), 0) FROM tx),
      'refunded', (SELECT coalesce(sum(amount), 0) FROM public.refunds WHERE society_id = p_society_id AND status = 'processed' AND processed_at >= v_start AND processed_at < v_end),
      'outstanding', (SELECT coalesce(sum(amount_payable - amount_paid), 0) FROM public.payments WHERE society_id = p_society_id AND status IN ('pending', 'partially_paid')),
      'by_method', (SELECT coalesce(jsonb_agg(x ORDER BY x.amount DESC), '[]'::jsonb) FROM (SELECT method, sum(amount) AS amount, count(*) AS count FROM tx GROUP BY method) x)
    ) END
  ) INTO r;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.report_summary(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_summary(uuid, date, date) TO authenticated;
