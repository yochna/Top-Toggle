-- =============================================================================
-- WhatsApp assistant (official Cloud API). Meta signs every webhook, so the
-- sender's number is trustworthy; which ACCOUNT it belongs to is proven either
-- by a phone number the person verified at sign-in, or by sending a one-time
-- code shown inside their signed-in account. Without that link the assistant
-- sees public information only.
-- =============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.whatsapp_contacts (
  wa_id text PRIMARY KEY CHECK (wa_id ~ '^[1-9][0-9]{7,14}$'),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  linked_at timestamptz,
  opted_in_at timestamptz NOT NULL DEFAULT now(),
  opted_out_at timestamptz,
  human_since timestamptz,
  pending_action jsonb,
  pending_expires_at timestamptz,
  link_attempts integer NOT NULL DEFAULT 0,
  link_attempts_at timestamptz,
  last_inbound_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_contacts_user ON public.whatsapp_contacts(user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.whatsapp_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  wa_message_id text UNIQUE,
  wa_id text NOT NULL REFERENCES public.whatsapp_contacts(wa_id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  sender text NOT NULL CHECK (sender IN ('customer', 'assistant', 'system', 'staff')),
  body text NOT NULL CHECK (length(body) <= 4096),
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'handled', 'sent', 'delivered', 'read', 'failed')),
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  staff_id uuid,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_contact ON public.whatsapp_messages(wa_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_pending ON public.whatsapp_messages(id) WHERE direction = 'in' AND status = 'received';

CREATE TABLE IF NOT EXISTS public.whatsapp_link_codes (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);

INSERT INTO public.permissions(key, description) VALUES ('support.chat', 'Read and answer WhatsApp conversations')
ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO public.role_permissions(role_id, permission_key)
SELECT id, 'support.chat' FROM public.roles WHERE key IN ('super_admin', 'operations', 'support') ON CONFLICT DO NOTHING;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['whatsapp_contacts', 'whatsapp_messages', 'whatsapp_link_codes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT SELECT ON public.whatsapp_contacts, public.whatsapp_messages TO authenticated;
DROP POLICY IF EXISTS p_whatsapp_contacts_staff ON public.whatsapp_contacts;
CREATE POLICY p_whatsapp_contacts_staff ON public.whatsapp_contacts FOR SELECT TO authenticated USING (public.has_permission('support.chat'));
DROP POLICY IF EXISTS p_whatsapp_messages_staff ON public.whatsapp_messages;
CREATE POLICY p_whatsapp_messages_staff ON public.whatsapp_messages FOR SELECT TO authenticated USING (public.has_permission('support.chat'));

-- ---------------------------------------------------------------------------
-- Account linking
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_whatsapp_link()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('linked_to', (SELECT '••••' || right(wa_id, 4) FROM public.whatsapp_contacts WHERE user_id = auth.uid()));
$$;
CREATE OR REPLACE FUNCTION public.create_whatsapp_link_code()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_code text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid()) THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  INSERT INTO public.whatsapp_link_codes(user_id, code, expires_at) VALUES (auth.uid(), v_code, now() + interval '10 minutes')
  ON CONFLICT (user_id) DO UPDATE SET code = EXCLUDED.code, expires_at = EXCLUDED.expires_at;
  RETURN v_code;
END $$;
CREATE OR REPLACE FUNCTION public.unlink_whatsapp()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.whatsapp_contacts SET user_id = NULL, linked_at = NULL, pending_action = NULL WHERE user_id = auth.uid();
$$;
CREATE OR REPLACE FUNCTION public.tt_wa_link(p_wa_id text, p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.whatsapp_contacts%ROWTYPE; v_user uuid;
BEGIN
  SELECT * INTO c FROM public.whatsapp_contacts WHERE wa_id = p_wa_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF c.link_attempts_at IS NULL OR c.link_attempts_at < now() - interval '1 hour' THEN c.link_attempts := 0; c.link_attempts_at := now(); END IF;
  UPDATE public.whatsapp_contacts SET link_attempts = c.link_attempts + 1, link_attempts_at = c.link_attempts_at WHERE wa_id = p_wa_id;
  IF c.link_attempts >= 5 THEN RETURN false; END IF;
  DELETE FROM public.whatsapp_link_codes WHERE code = upper(trim(p_code)) AND expires_at > now() RETURNING user_id INTO v_user;
  IF v_user IS NULL THEN RETURN false; END IF;
  UPDATE public.whatsapp_contacts SET user_id = NULL, linked_at = NULL WHERE user_id = v_user AND wa_id <> p_wa_id;
  UPDATE public.whatsapp_contacts SET user_id = v_user, linked_at = now(), pending_action = NULL WHERE wa_id = p_wa_id;
  PERFORM public.tt_audit('whatsapp.linked', 'profiles', v_user, '{}'::jsonb);
  RETURN true;
END $$;

-- ---------------------------------------------------------------------------
-- Inbox
-- ---------------------------------------------------------------------------
-- Stores the message once; Meta re-sends the same id until it gets a 200.
CREATE OR REPLACE FUNCTION public.tt_wa_receive(p_wa_id text, p_message_id text, p_body text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid;
BEGIN
  SELECT id INTO v_user FROM public.profiles p WHERE p.phone = '+' || p_wa_id AND p.phone_verified_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.whatsapp_contacts w WHERE w.user_id = p.id) LIMIT 1;
  INSERT INTO public.whatsapp_contacts(wa_id, user_id, linked_at, last_inbound_at) VALUES (p_wa_id, v_user, CASE WHEN v_user IS NOT NULL THEN now() END, now())
  ON CONFLICT (wa_id) DO UPDATE SET last_inbound_at = now();
  INSERT INTO public.whatsapp_messages(wa_message_id, wa_id, direction, sender, body) VALUES (p_message_id, p_wa_id, 'in', 'customer', left(p_body, 4096))
  ON CONFLICT (wa_message_id) DO NOTHING;
END $$;

-- Takes one unanswered message under a two-minute lease. One at a time per
-- contact, in order, so replies do not cross. Gives up after three tries.
CREATE OR REPLACE FUNCTION public.tt_wa_claim(p_wa_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m public.whatsapp_messages%ROWTYPE; c public.whatsapp_contacts%ROWTYPE;
BEGIN
  SELECT x.* INTO m FROM public.whatsapp_messages x JOIN public.whatsapp_contacts w ON w.wa_id = x.wa_id
  WHERE x.direction = 'in' AND x.status = 'received' AND (p_wa_id IS NULL OR x.wa_id = p_wa_id)
    AND (x.lease_until IS NULL OR x.lease_until < now()) AND x.created_at > now() - interval '20 hours'
    AND NOT EXISTS (SELECT 1 FROM public.whatsapp_messages y WHERE y.wa_id = x.wa_id AND y.direction = 'in' AND y.status = 'received' AND y.id < x.id AND y.created_at > now() - interval '20 hours')
  ORDER BY x.id LIMIT 1 FOR UPDATE OF w, x SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.whatsapp_messages SET lease_until = now() + interval '2 minutes', attempts = attempts + 1,
    status = CASE WHEN attempts >= 2 THEN 'handled' ELSE status END WHERE id = m.id;
  SELECT * INTO c FROM public.whatsapp_contacts WHERE wa_id = m.wa_id;
  RETURN jsonb_build_object('id', m.id, 'wa_message_id', m.wa_message_id, 'wa_id', m.wa_id, 'body', m.body, 'attempt', m.attempts + 1,
    'user_id', c.user_id, 'opted_out', c.opted_out_at IS NOT NULL, 'human', c.human_since IS NOT NULL,
    'pending', CASE WHEN c.pending_expires_at > now() THEN c.pending_action END,
    'recent_count', (SELECT count(*) FROM public.whatsapp_messages r WHERE r.wa_id = m.wa_id AND r.direction = 'in' AND r.created_at > now() - interval '10 minutes'),
    'day_count', (SELECT count(*) FROM public.whatsapp_messages r WHERE r.wa_id = m.wa_id AND r.direction = 'in' AND r.created_at > now() - interval '1 day'),
    'history', (SELECT coalesce(jsonb_agg(jsonb_build_object('sender', h.sender, 'body', left(h.body, 1000)) ORDER BY h.id), '[]'::jsonb)
      FROM (SELECT * FROM public.whatsapp_messages h0 WHERE h0.wa_id = m.wa_id AND h0.id < m.id AND h0.status <> 'failed' AND h0.created_at > now() - interval '1 day'
              AND h0.created_at > coalesce(c.linked_at, '-infinity') ORDER BY h0.id DESC LIMIT 12) h));
END $$;
CREATE OR REPLACE FUNCTION public.tt_wa_finish(p_id bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.whatsapp_messages SET status = 'handled', lease_until = NULL WHERE id = p_id AND direction = 'in';
$$;
CREATE OR REPLACE FUNCTION public.tt_wa_status(p_message_id text, p_status text, p_error text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.whatsapp_messages SET status = p_status, error = left(p_error, 300)
  WHERE wa_message_id = p_message_id AND direction = 'out' AND p_status IN ('sent', 'delivered', 'read', 'failed')
    AND array_position(ARRAY['sent', 'delivered', 'read', 'failed'], p_status) > coalesce(array_position(ARRAY['sent', 'delivered', 'read', 'failed'], status), 0);
$$;
CREATE OR REPLACE FUNCTION public.tt_wa_set_opt(p_wa_id text, p_in boolean)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.whatsapp_contacts SET opted_out_at = CASE WHEN p_in THEN NULL ELSE now() END,
    opted_in_at = CASE WHEN p_in THEN now() ELSE opted_in_at END, pending_action = NULL WHERE wa_id = p_wa_id;
$$;
CREATE OR REPLACE FUNCTION public.tt_wa_escalate(p_wa_id text, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u uuid; v_new boolean;
BEGIN
  UPDATE public.whatsapp_contacts SET human_since = now(), pending_action = NULL WHERE wa_id = p_wa_id AND human_since IS NULL;
  v_new := FOUND;
  IF NOT v_new THEN RETURN; END IF;
  FOR u IN SELECT public.tt_users_with_permission('support.chat') LOOP
    PERFORM public.tt_notify(u, 'whatsapp.escalated', 'WhatsApp chat needs a person', left(p_reason, 200), '/admin/whatsapp?c=' || p_wa_id, 'whatsapp', NULL,
      'wa.escalated:' || p_wa_id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'));
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- What the assistant can look up. p_user_id is always the LINKED account,
-- filled in by the server, never by the model.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_wa_bookings(p_user_id uuid, p_reference text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.at DESC), '[]'::jsonb) FROM (
    SELECT b.created_at AS at, jsonb_build_object(
      'reference', b.reference, 'service', c.name, 'issue', sc.name, 'status', b.status, 'when', public.tt_fmt_when(b.preferred_start),
      'technician', pr.full_name, 'pending_estimate', (SELECT e.total_amount FROM public.booking_estimates e WHERE e.booking_id = b.id AND e.status = 'pending' LIMIT 1),
      'visit_charge', CASE WHEN b.visit_fee > 0 THEN jsonb_build_object('amount', b.visit_fee, 'status', coalesce((SELECT f.status::text FROM public.visit_fees f WHERE f.booking_id = b.id ORDER BY f.created_at DESC LIMIT 1), 'not due yet')) END,
      'payment', (SELECT jsonb_build_object('status', p.status, 'due', p.amount_payable - p.amount_paid, 'paid', p.amount_paid, 'refunded', p.amount_refunded) FROM public.payments p WHERE p.booking_id = b.id),
      'online_refunds', (SELECT jsonb_agg(jsonb_build_object('amount', r.amount_paise / 100.0, 'status', r.status)) FROM public.gateway_refunds r JOIN public.gateway_payments g ON g.gateway_payment_id = r.gateway_payment_id JOIN public.gateway_orders o ON o.id = g.order_id WHERE o.booking_id = b.id),
      'complaints', (SELECT jsonb_agg(jsonb_build_object('reference', k.reference, 'status', k.status, 'revisit', (SELECT v.reference FROM public.bookings v WHERE v.id = k.revisit_booking_id))) FROM public.complaints k WHERE k.booking_id = b.id),
      'link', '/app/jobs/' || b.id) AS j
    FROM public.bookings b JOIN public.service_categories c ON c.id = b.category_id
    LEFT JOIN public.service_subcategories sc ON sc.id = b.subcategory_id LEFT JOIN public.pros pr ON pr.id = b.pro_id
    WHERE b.customer_id = p_user_id AND p_user_id IS NOT NULL AND (p_reference IS NULL OR upper(b.reference) = upper(trim(p_reference)))
    ORDER BY b.created_at DESC LIMIT 5) x;
$$;

-- An action waits here until the customer replies YES in their own words; the
-- model can only ask for it.
CREATE OR REPLACE FUNCTION public.tt_wa_propose(p_wa_id text, p_action text, p_reference text, p_text text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid; b public.bookings%ROWTYPE;
BEGIN
  IF p_action NOT IN ('cancel', 'complaint') THEN RAISE EXCEPTION 'bad action' USING ERRCODE = '22023'; END IF;
  SELECT user_id INTO v_user FROM public.whatsapp_contacts WHERE wa_id = p_wa_id;
  SELECT * INTO b FROM public.bookings WHERE customer_id = v_user AND upper(reference) = upper(trim(p_reference));
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'message', 'No such booking on this account.'); END IF;
  IF p_action = 'cancel' AND b.status NOT IN ('open', 'assigned') THEN RETURN jsonb_build_object('ok', false, 'message', 'This booking can no longer be cancelled here. Offer a person.'); END IF;
  IF length(trim(coalesce(p_text, ''))) NOT BETWEEN 5 AND 1500 THEN RETURN jsonb_build_object('ok', false, 'message', 'Ask the customer for a short reason or description first.'); END IF;
  UPDATE public.whatsapp_contacts SET pending_action = jsonb_build_object('action', p_action, 'booking_id', b.id, 'reference', b.reference, 'text', trim(p_text)),
    pending_expires_at = now() + interval '10 minutes' WHERE wa_id = p_wa_id;
  RETURN jsonb_build_object('ok', true, 'reference', b.reference);
END $$;
-- Runs the stored action as the linked customer, through the same functions
-- and rules the app uses.
CREATE OR REPLACE FUNCTION public.tt_wa_confirm(p_wa_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.whatsapp_contacts%ROWTYPE; r jsonb; a jsonb;
BEGIN
  SELECT * INTO c FROM public.whatsapp_contacts WHERE wa_id = p_wa_id FOR UPDATE;
  a := c.pending_action;
  IF a IS NULL OR c.user_id IS NULL OR c.pending_expires_at <= now() THEN RETURN jsonb_build_object('ok', false, 'message', 'That request has expired. Please ask again.'); END IF;
  UPDATE public.whatsapp_contacts SET pending_action = NULL WHERE wa_id = p_wa_id;
  PERFORM set_config('request.jwt.claim.sub', c.user_id::text, true), set_config('request.jwt.claims', jsonb_build_object('sub', c.user_id, 'role', 'authenticated')::text, true);
  BEGIN
    IF a->>'action' = 'cancel' THEN
      PERFORM public.transition_booking((a->>'booking_id')::uuid, 'cancelled', a->>'text');
      r := jsonb_build_object('ok', true, 'action', 'cancel', 'reference', a->>'reference');
    ELSE
      r := public.raise_complaint((a->>'booking_id')::uuid, 'WhatsApp: ' || (a->>'reference'), a->>'text', false);
      r := jsonb_build_object('ok', true, 'action', 'complaint', 'reference', r->>'reference');
    END IF;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN r := jsonb_build_object('ok', false, 'message', SQLERRM);
  END;
  PERFORM set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
  RETURN r;
END $$;

-- ---------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_whatsapp_handoff(p_wa_id text, p_human boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission('support.chat') THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  UPDATE public.whatsapp_contacts SET human_since = CASE WHEN p_human THEN coalesce(human_since, now()) END WHERE wa_id = p_wa_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation not found.' USING ERRCODE = 'P0001'; END IF;
  PERFORM public.tt_audit(CASE WHEN p_human THEN 'whatsapp.taken_over' ELSE 'whatsapp.handed_back' END, 'whatsapp', NULL, jsonb_build_object('contact', '…' || right(p_wa_id, 4)));
END $$;

-- Messages are kept 90 days.
CREATE OR REPLACE FUNCTION public.tt_wa_purge()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  DELETE FROM public.whatsapp_messages WHERE created_at < now() - interval '90 days'; GET DIAGNOSTICS n = ROW_COUNT;
  DELETE FROM public.whatsapp_link_codes WHERE expires_at < now();
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.tt_wa_link(text, text),
  public.tt_wa_receive(text, text, text),
  public.tt_wa_claim(text),
  public.tt_wa_finish(bigint),
  public.tt_wa_status(text, text, text),
  public.tt_wa_set_opt(text, boolean),
  public.tt_wa_escalate(text, text),
  public.tt_wa_bookings(uuid, text),
  public.tt_wa_propose(text, text, text, text),
  public.tt_wa_confirm(text),
  public.tt_wa_purge()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tt_wa_link(text, text),
  public.tt_wa_receive(text, text, text),
  public.tt_wa_claim(text),
  public.tt_wa_finish(bigint),
  public.tt_wa_status(text, text, text),
  public.tt_wa_set_opt(text, boolean),
  public.tt_wa_escalate(text, text),
  public.tt_wa_bookings(uuid, text),
  public.tt_wa_propose(text, text, text, text),
  public.tt_wa_confirm(text),
  public.tt_wa_purge()
  TO service_role;
REVOKE ALL ON FUNCTION public.my_whatsapp_link(),
  public.create_whatsapp_link_code(),
  public.unlink_whatsapp(),
  public.set_whatsapp_handoff(text, boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_whatsapp_link(),
  public.create_whatsapp_link_code(),
  public.unlink_whatsapp(),
  public.set_whatsapp_handoff(text, boolean)
  TO authenticated;

-- New functions are no longer open to everyone by default. Each migration must
-- grant what it needs (this is how tt_audit was left exposed).
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

COMMIT;
