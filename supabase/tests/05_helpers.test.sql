-- Helpers for the other test files. Only ever loaded into the throwaway database.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

-- Run SQL and expect an error with this SQLSTATE.
CREATE OR REPLACE FUNCTION public.t_expect(p_sql text, p_code text, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RAISE EXCEPTION 'ASSERTION FAILED: % (no error)', p_what USING ERRCODE = 'XX000';
EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE = 'XX000' THEN RAISE; END IF;
  IF SQLSTATE <> p_code THEN RAISE EXCEPTION 'ASSERTION FAILED: % (got % %)', p_what, SQLSTATE, SQLERRM; END IF;
END $$;
-- Same, and the message has to match too, so a test can't pass for the wrong reason.
CREATE FUNCTION public.t_refuse(p_sql text, p_like text, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RAISE EXCEPTION 'ASSERTION FAILED: % (no error)', p_what USING ERRCODE = 'XX000';
EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE = 'XX000' THEN RAISE; END IF;
  IF SQLERRM NOT ILIKE '%' || p_like || '%' THEN RAISE EXCEPTION 'ASSERTION FAILED: % (got % %)', p_what, SQLSTATE, SQLERRM; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.t_assert(p_ok boolean, p_what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'ASSERTION FAILED: %', p_what; END IF; END $$;
CREATE FUNCTION public.t_as(p_user uuid) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', p_user::text, false); $$;

-- Books like the website does: complete address, photo uploaded first.
CREATE FUNCTION public.t_book(p_address uuid, p_category uuid, p_sub uuid, p_text text, p_priority public.booking_priority DEFAULT 'normal', p_date date DEFAULT NULL, p_slot time DEFAULT NULL,
  p_key uuid DEFAULT NULL, p_fee numeric DEFAULT NULL, p_society uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k uuid := coalesce(p_key, gen_random_uuid()); f text := k || '/issue.jpg';
BEGIN
  UPDATE public.addresses SET flat_no = coalesce(flat_no, '1'), building = coalesce(building, 'Test Heights') WHERE id = p_address AND user_id = auth.uid();
  INSERT INTO storage.objects(bucket_id, name, owner, owner_id, metadata) SELECT 'booking-media', f, auth.uid(), auth.uid()::text, '{"mimetype":"image/jpeg","size":1000}'
  WHERE NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'booking-media' AND name = f);
  RETURN public.create_booking(p_address, p_category, p_sub, p_text, p_priority, p_date, p_slot, k, p_fee, ARRAY[f], p_society);
END $$;

-- Puts a waiting job into the state of one a Pro took before the new flow
-- (flow 1). Those jobs still have to finish correctly, dues included.
CREATE FUNCTION public.t_old_job(p_booking uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p uuid := public.current_approved_pro_id();
BEGIN
  IF p IS NULL THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  UPDATE public.bookings SET flow = 1, status = 'assigned', pro_id = p, claimed_at = now(), assigned_by = NULL, visit_payment_status = 'not_due' WHERE id = p_booking AND status = 'open';
  IF NOT FOUND THEN RAISE EXCEPTION 'not open' USING ERRCODE = 'P0001'; END IF;
END $$;
-- Gives a job to one particular Pro, with every check assign_booking makes. No
-- browser can do this: approve_booking picks the Pro (see 96_auto_assign).
CREATE FUNCTION public.t_give(p_booking uuid, p_pro uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.assign_booking(p_booking, p_pro); $$;
GRANT EXECUTE ON FUNCTION public.t_give(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.t_expect(text, text, text), public.t_refuse(text, text, text), public.t_assert(boolean, text), public.t_as(uuid) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.t_book(uuid, uuid, uuid, text, public.booking_priority, date, time, uuid, numeric, uuid), public.t_old_job(uuid) TO authenticated;
