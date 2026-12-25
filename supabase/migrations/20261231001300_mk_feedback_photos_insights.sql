-- Website feedback, profile photos, the WhatsApp thank-you, and the numbers
-- behind the admin insights.

-- ---------------------------------------------------------------------------
-- 1. Feedback and support requests, from anyone
-- ---------------------------------------------------------------------------
CREATE TABLE public.site_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('problem', 'suggestion', 'experience', 'support')),
  message text NOT NULL CHECK (length(trim(message)) BETWEEN 10 AND 2000),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  name text CHECK (length(name) <= 120),
  contact text CHECK (length(contact) <= 160),
  page text CHECK (length(page) <= 200),
  screenshot_path text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'resolved')),
  notes text CHECK (length(notes) <= 2000),
  resolution text CHECK (length(resolution) <= 1000),
  handled_by uuid,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'resolved' OR (resolution IS NOT NULL AND resolved_at IS NOT NULL))
);
CREATE INDEX site_feedback_queue ON public.site_feedback(status, created_at DESC);
CREATE INDEX site_feedback_user ON public.site_feedback(user_id, created_at DESC) WHERE user_id IS NOT NULL;
ALTER TABLE public.site_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.site_feedback FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.site_feedback TO service_role;
GRANT SELECT ON public.site_feedback TO authenticated;
CREATE POLICY p_site_feedback_staff ON public.site_feedback FOR SELECT TO authenticated USING (public.has_permission('complaints.view'));

-- The sender's own list, without our notes.
CREATE FUNCTION public.my_feedback() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM (SELECT reference, kind, message, status, resolution, created_at, resolved_at FROM public.site_feedback
    WHERE user_id = auth.uid() ORDER BY created_at DESC LIMIT 30) x;
$$;

-- Called by our server only, after its own rate limit and image check.
CREATE FUNCTION public.tt_submit_feedback(p_user_id uuid, p_kind text, p_message text, p_name text, p_contact text, p_page text, p_screenshot text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_ref text; v_id uuid;
BEGIN
  IF length(trim(coalesce(p_message, ''))) NOT BETWEEN 10 AND 2000 THEN RAISE EXCEPTION 'Tell us a little more (10 to 2000 characters).' USING ERRCODE = 'P0001'; END IF;
  -- The same words twice within an hour are a double tap.
  SELECT reference INTO v_ref FROM public.site_feedback WHERE message = trim(p_message) AND user_id IS NOT DISTINCT FROM p_user_id
    AND contact IS NOT DISTINCT FROM nullif(trim(p_contact), '') AND created_at > now() - interval '1 hour' LIMIT 1;
  IF v_ref IS NOT NULL THEN RETURN v_ref; END IF;
  v_ref := public.tt_next_reference('feedback', 'FB');
  INSERT INTO public.site_feedback(reference, kind, message, user_id, name, contact, page, screenshot_path)
  VALUES (v_ref, p_kind, trim(p_message), p_user_id, nullif(trim(p_name), ''), nullif(trim(p_contact), ''), left(p_page, 200), p_screenshot) RETURNING id INTO v_id;
  PERFORM public.tt_alert_staff('complaints.view', 'feedback.received', CASE p_kind WHEN 'support' THEN 'Support request ' WHEN 'problem' THEN 'Problem report ' ELSE 'Feedback ' END || v_ref,
    left(trim(p_message), 160), '/admin/feedback', 'site_feedback', v_id, 'feedback:' || v_id);
  RETURN v_ref;
END $$;

CREATE FUNCTION public.update_feedback(p_id uuid, p_status text, p_notes text, p_resolution text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f public.site_feedback%ROWTYPE; v_res text := nullif(trim(coalesce(p_resolution, '')), '');
BEGIN
  IF NOT public.has_permission('complaints.manage') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO f FROM public.site_feedback WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Feedback not found.' USING ERRCODE = 'P0001'; END IF;
  IF p_status NOT IN ('pending', 'in_progress', 'resolved') THEN RAISE EXCEPTION 'Choose a status.' USING ERRCODE = 'P0001'; END IF;
  IF p_status = 'resolved' AND length(coalesce(v_res, '')) < 5 THEN RAISE EXCEPTION 'Write what was done. The sender will see it.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.site_feedback SET status = p_status, notes = nullif(trim(p_notes), ''), resolution = v_res, handled_by = auth.uid(), updated_at = now(),
    resolved_at = CASE WHEN p_status = 'resolved' THEN coalesce(resolved_at, now()) END WHERE id = f.id;
  IF f.user_id IS NOT NULL AND f.status <> p_status AND p_status <> 'pending' THEN
    PERFORM public.tt_notify(f.user_id, 'feedback.' || p_status, f.reference || CASE p_status WHEN 'resolved' THEN ': resolved' ELSE ': we are looking at it' END,
      coalesce(CASE WHEN p_status = 'resolved' THEN v_res END, 'Our team has started on your message.'), '/app/support', 'site_feedback', f.id, 'feedback.' || p_status || ':' || f.id);
  END IF;
  PERFORM public.tt_audit('feedback.updated', 'site_feedback', f.id, jsonb_build_object('from', f.status, 'to', p_status));
END $$;

INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types) VALUES
  ('feedback', 'feedback', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('avatars', 'avatars', false, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
CREATE POLICY p_feedback_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'feedback' AND public.has_permission('complaints.view'));

-- ---------------------------------------------------------------------------
-- 2. Optional profile photo
-- ---------------------------------------------------------------------------
CREATE POLICY p_avatars_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND public.tt_path_uuid(name, 1) = auth.uid() AND public.storage_room_left('avatars', auth.uid()::text, 5));
CREATE POLICY p_avatars_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND (public.tt_path_uuid(name, 1) = auth.uid() OR public.has_permission('customers.view')));
CREATE POLICY p_avatars_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'avatars' AND public.tt_path_uuid(name, 1) = auth.uid());

CREATE FUNCTION public.set_avatar(p_path text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'storage' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_path IS NOT NULL AND (split_part(p_path, '/', 1) <> auth.uid()::text OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'avatars' AND o.name = p_path)) THEN
    RAISE EXCEPTION 'The photo did not upload. Try again.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.profiles SET avatar_path = p_path WHERE id = auth.uid();
END $$;
-- Only through the function above, which checks the file.
REVOKE UPDATE (avatar_path) ON public.profiles FROM authenticated;

-- A Pro can take their photo down as well as change it.
SELECT public.tt_patch('public.set_pro_photo',
  'IF split_part(coalesce(p_path, ''''), ''/'', 1) <> auth.uid()::text OR NOT EXISTS (', 'IF p_path IS NOT NULL AND (split_part(p_path, ''/'', 1) <> auth.uid()::text OR NOT EXISTS (',
  'o.bucket_id = ''pro-photos'' AND o.name = p_path) THEN', 'o.bucket_id = ''pro-photos'' AND o.name = p_path)) THEN');

-- ---------------------------------------------------------------------------
-- 3. WhatsApp thank-you after a completed job: once per job, by key
-- ---------------------------------------------------------------------------
CREATE TABLE public.service_messages (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'pending_integration', 'skipped', 'sent', 'delivered', 'read', 'failed')),
  provider_message_id text UNIQUE,
  error text,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX service_messages_queue ON public.service_messages(next_attempt_at) WHERE status = 'queued';
ALTER TABLE public.service_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.service_messages FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.service_messages TO service_role;
GRANT SELECT ON public.service_messages TO authenticated;
CREATE POLICY p_service_messages_read ON public.service_messages FOR SELECT TO authenticated USING (public.has_permission('bookings.view_all'));

-- The number to write to, only if this customer connected WhatsApp and still wants messages.
CREATE FUNCTION public.tt_wa_consented(p_user_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT c.wa_id FROM public.whatsapp_contacts c WHERE c.user_id = p_user_id AND c.linked_at IS NOT NULL AND c.opted_out_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.notification_preferences p WHERE p.user_id = p_user_id AND p.channel = 'whatsapp' AND NOT p.enabled) LIMIT 1;
$$;
CREATE FUNCTION public.tt_queue_thanks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  INSERT INTO public.service_messages(booking_id, status, error)
  SELECT NEW.id, CASE WHEN w IS NULL THEN 'skipped' ELSE 'queued' END, CASE WHEN w IS NULL THEN 'WhatsApp not connected or turned off' END FROM public.tt_wa_consented(NEW.customer_id) w
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_booking_thanks AFTER UPDATE OF status ON public.bookings FOR EACH ROW
  WHEN (NEW.status = 'closed' AND OLD.status = 'work_completed') EXECUTE FUNCTION public.tt_queue_thanks();

CREATE FUNCTION public.tt_claim_thanks(p_limit integer DEFAULT 20) RETURNS TABLE(booking_id uuid, wa_id text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  -- Consent is checked again, and a day-old thank-you is not worth sending.
  UPDATE public.service_messages m SET status = CASE WHEN m.attempts >= 5 THEN 'failed' ELSE 'skipped' END, error = coalesce(m.error, 'out of date or turned off'), updated_at = now()
  FROM public.bookings b WHERE b.id = m.booking_id AND m.status = 'queued' AND m.next_attempt_at <= now()
    AND (m.attempts >= 5 OR m.created_at < now() - interval '24 hours' OR public.tt_wa_consented(b.customer_id) IS NULL);
  RETURN QUERY
  WITH picked AS (SELECT m.booking_id FROM public.service_messages m WHERE m.status = 'queued' AND m.next_attempt_at <= now()
      ORDER BY m.next_attempt_at LIMIT greatest(1, least(p_limit, 100)) FOR UPDATE SKIP LOCKED),
  upd AS (UPDATE public.service_messages m SET attempts = m.attempts + 1, next_attempt_at = now() + interval '5 minutes', updated_at = now()
      FROM picked WHERE m.booking_id = picked.booking_id RETURNING m.booking_id)
  SELECT upd.booking_id, public.tt_wa_consented(b.customer_id) FROM upd JOIN public.bookings b ON b.id = upd.booking_id;
END $$;
-- p_retry only when the provider certainly did not take the message.
CREATE FUNCTION public.tt_finish_thanks(p_booking_id uuid, p_status text, p_message_id text, p_error text, p_retry boolean) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.service_messages m SET status = CASE WHEN p_status = 'failed' AND p_retry AND m.attempts < 5 THEN 'queued' ELSE p_status END,
    next_attempt_at = now() + make_interval(mins => (2 ^ m.attempts)::integer), provider_message_id = p_message_id, error = left(p_error, 300), updated_at = now()
  WHERE m.booking_id = p_booking_id AND m.status = 'queued';
$$;
CREATE OR REPLACE FUNCTION public.tt_wa_status(p_message_id text, p_status text, p_error text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.whatsapp_messages SET status = p_status, error = left(p_error, 300)
  WHERE wa_message_id = p_message_id AND direction = 'out' AND p_status IN ('sent', 'delivered', 'read', 'failed')
    AND array_position(ARRAY['sent', 'delivered', 'read', 'failed'], p_status) > coalesce(array_position(ARRAY['sent', 'delivered', 'read', 'failed'], status), 0);
  UPDATE public.service_messages SET status = p_status, error = left(p_error, 300), updated_at = now()
  WHERE provider_message_id = p_message_id AND p_status IN ('sent', 'delivered', 'read', 'failed')
    AND array_position(ARRAY['sent', 'delivered', 'read', 'failed'], p_status) > coalesce(array_position(ARRAY['sent', 'delivered', 'read', 'failed'], status), 0);
$$;

-- ---------------------------------------------------------------------------
-- 4. The assistant follows the new booking flow
-- ---------------------------------------------------------------------------
SELECT public.tt_patch('public.tt_wa_bookings',
  'coalesce((SELECT f.status::text FROM public.visit_fees f WHERE f.booking_id = b.id ORDER BY f.created_at DESC LIMIT 1), ''not due yet'')',
  'CASE WHEN b.flow = 1 THEN coalesce((SELECT f.status::text FROM public.visit_fees f WHERE f.booking_id = b.id ORDER BY f.created_at DESC LIMIT 1), ''not due yet'') ELSE coalesce(b.visit_payment_status::text, ''not_due'') END',
  '''visit_charge'', CASE', '''rate_first'', (SELECT r.reference FROM public.bookings r WHERE r.id = public.tt_rating_due(b.id)), ''visit_charge'', CASE');
SELECT public.tt_patch('public.tt_wa_propose',
  'b.status NOT IN (''open'', ''assigned'')', 'b.status <> ''open''',
  'This booking can no longer be cancelled here. Offer a person.', 'This booking is already approved. Only our team can cancel it now. The customer can ask on the booking page.');

-- ---------------------------------------------------------------------------
-- 5. Numbers for the insights panel. Counts only: no names, phones or addresses.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.admin_insights(p_from date, p_to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_tz text := public.tt_tz(); v_len integer := p_to - p_from + 1; v_start timestamptz; v_end timestamptz; v_prev timestamptz; v_money boolean := public.has_permission('payments.view'); s public.app_settings := public.tt_settings();
BEGIN
  IF NOT public.has_permission('reports.view') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR v_len NOT BETWEEN 1 AND 366 THEN RAISE EXCEPTION 'Choose a date range of up to one year.' USING ERRCODE = 'P0001'; END IF;
  v_start := p_from::timestamp AT TIME ZONE v_tz; v_end := (p_to + 1)::timestamp AT TIME ZONE v_tz; v_prev := (p_from - v_len)::timestamp AT TIME ZONE v_tz;
  RETURN (
    WITH cur AS (SELECT * FROM public.bookings WHERE created_at >= v_start AND created_at < v_end AND revisit_of IS NULL),
    prev AS (SELECT * FROM public.bookings WHERE created_at >= v_prev AND created_at < v_start AND revisit_of IS NULL),
    rv AS (SELECT r.rating, b.category_id FROM public.reviews r JOIN public.bookings b ON b.id = r.booking_id WHERE r.created_at >= v_start AND r.created_at < v_end),
    tx AS (SELECT t.amount, b.category_id, t.paid_at FROM public.payment_transactions t JOIN public.payments p ON p.id = t.payment_id JOIN public.bookings b ON b.id = p.booking_id
      WHERE t.status = 'succeeded' AND t.paid_at >= v_prev AND t.paid_at < v_end)
    SELECT jsonb_build_object('from', p_from, 'to', p_to, 'days', v_len,
      'bookings', (SELECT count(*) FROM cur), 'previous', (SELECT count(*) FROM prev),
      'urgent', (SELECT count(*) FROM cur WHERE priority = 'emergency'),
      'completed', (SELECT count(*) FROM cur WHERE status = 'closed'),
      'cancelled_waiting', (SELECT count(*) FROM cur WHERE status = 'cancelled' AND rejected_at IS NULL AND approved_at IS NULL),
      'cancelled_approved', (SELECT count(*) FROM cur WHERE status = 'cancelled' AND rejected_at IS NULL AND approved_at IS NOT NULL),
      'rejected', (SELECT count(*) FROM cur WHERE rejected_at IS NOT NULL),
      'missed', (SELECT count(*) FROM cur WHERE missed_alerted_at IS NOT NULL),
      'approve_minutes', (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM approved_at - created_at)) / 60)::numeric) FROM cur WHERE approved_at IS NOT NULL),
      'approved', (SELECT count(*) FROM cur WHERE approved_at IS NOT NULL),
      'payments_refused', (SELECT count(*) FROM public.visit_payments WHERE status = 'rejected' AND submitted_at >= v_start AND submitted_at < v_end),
      'payments_checked', (SELECT count(*) FROM public.visit_payments WHERE status <> 'submitted' AND submitted_at >= v_start AND submitted_at < v_end),
      'visit_charge', (SELECT amount_paise / 100.0 FROM public.visit_fee_config WHERE id), 'urgent_charge', (SELECT urgent_amount_paise / 100.0 FROM public.visit_fee_config WHERE id),
      'per_day', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'n', (SELECT count(*) FROM cur WHERE (created_at AT TIME ZONE v_tz)::date = d::date)) ORDER BY d), '[]'::jsonb) FROM generate_series(p_from, p_to, interval '1 day') d),
      'weekdays', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', x.wd, 'n', x.n, 'of', (SELECT count(*) FROM generate_series(p_from, p_to, interval '1 day') g WHERE extract(isodow FROM g) = x.wd)) ORDER BY x.wd), '[]'::jsonb)
        FROM (SELECT extract(isodow FROM created_at AT TIME ZONE v_tz)::integer AS wd, count(*) AS n FROM cur GROUP BY 1) x),
      'hours', (SELECT coalesce(jsonb_agg(jsonb_build_object('hour', x.h, 'n', x.n) ORDER BY x.h), '[]'::jsonb) FROM (SELECT extract(hour FROM preferred_start AT TIME ZONE v_tz)::integer AS h, count(*) AS n FROM cur WHERE priority <> 'emergency' GROUP BY 1) x),
      -- Slots people are being turned away from in the coming week.
      'full_slots', (SELECT count(*) FROM (SELECT 1 FROM public.bookings WHERE status <> 'cancelled' AND priority <> 'emergency' AND preferred_start BETWEEN now() AND now() + interval '7 days' GROUP BY preferred_start HAVING count(*) >= s.max_bookings_per_slot) f),
      'categories', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.n DESC, x.name), '[]'::jsonb) FROM (SELECT c.name,
          (SELECT count(*) FROM cur WHERE category_id = c.id) AS n, (SELECT count(*) FROM prev WHERE category_id = c.id) AS previous,
          (SELECT count(*) FROM cur WHERE category_id = c.id AND priority = 'emergency') AS urgent,
          (SELECT count(*) FROM cur WHERE category_id = c.id AND status = 'cancelled') AS cancelled,
          (SELECT count(*) FROM public.pros p JOIN public.pro_skills k ON k.pro_id = p.id AND k.category_id = c.id WHERE p.status = 'approved' AND public.tt_pro_cleared(p.id, NULL)) AS pros,
          (SELECT count(*) FROM public.complaints q WHERE q.category_id = c.id AND q.created_at >= v_start AND q.created_at < v_end) AS complaints,
          (SELECT count(*) FROM rv WHERE rv.category_id = c.id) AS ratings, (SELECT round(avg(rating), 2) FROM rv WHERE rv.category_id = c.id) AS rating, (SELECT count(*) FROM rv WHERE rv.category_id = c.id AND rating <= 3) AS low_ratings,
          (SELECT count(*) FROM public.booking_estimates e JOIN cur ON cur.id = e.booking_id WHERE cur.category_id = c.id AND e.status IN ('approved', 'rejected')) AS estimates,
          (SELECT count(*) FROM public.booking_estimates e JOIN cur ON cur.id = e.booking_id WHERE cur.category_id = c.id AND e.status = 'rejected') AS estimates_refused,
          CASE WHEN v_money THEN (SELECT coalesce(sum(amount), 0) FROM tx WHERE tx.category_id = c.id AND paid_at >= v_start) END AS revenue
        FROM public.service_categories c WHERE c.is_active) x),
      'areas', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.n DESC), '[]'::jsonb) FROM (SELECT cur.pincode, coalesce(max(a.area_name), cur.pincode) AS area, count(*) AS n,
          (SELECT count(*) FROM public.pros p WHERE p.status = 'approved' AND (p.base_pincode = cur.pincode OR cur.pincode = ANY (p.service_pincodes)) AND public.tt_pro_cleared(p.id, NULL)) AS pros
        FROM cur LEFT JOIN public.service_areas a ON a.pincode = cur.pincode GROUP BY cur.pincode ORDER BY 3 DESC LIMIT 10) x),
      'feedback', (SELECT coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) FROM (SELECT kind, count(*) AS n FROM public.site_feedback WHERE created_at >= v_start AND created_at < v_end GROUP BY kind) x),
      'ratings', (SELECT count(*) FROM rv), 'rating', (SELECT round(avg(rating), 2) FROM rv), 'low_ratings', (SELECT count(*) FROM rv WHERE rating <= 3),
      'complaints', (SELECT count(*) FROM public.complaints WHERE created_at >= v_start AND created_at < v_end),
      'complaints_previous', (SELECT count(*) FROM public.complaints WHERE created_at >= v_prev AND created_at < v_start),
      'revenue', CASE WHEN v_money THEN (SELECT coalesce(sum(amount), 0) FROM tx WHERE paid_at >= v_start) END,
      'revenue_previous', CASE WHEN v_money THEN (SELECT coalesce(sum(amount), 0) FROM tx WHERE paid_at < v_start) END));
END $$;

SELECT public.tt_patch('public.report_summary', '''avg_hours_to_complete'',',
  '''median_minutes_to_approve'', (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM approved_at - created_at)) / 60.0)::numeric, 1) FROM created WHERE approved_at IS NOT NULL),
      ''avg_hours_to_complete'',');

SELECT public.tt_seal();
SELECT public.tt_expose('my_feedback', 'update_feedback', 'set_avatar', 'admin_insights');
DROP FUNCTION public.tt_patch(regproc, text[]);
DROP FUNCTION public.tt_expose(text[]);
DROP FUNCTION public.tt_seal();
