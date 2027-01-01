-- Job photos are deleted once the job is over (20261231002000).
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
SELECT public.t_assert((SELECT file_size_limit FROM storage.buckets WHERE id = 'booking-media') = 1048576, 'big photos are refused');
SELECT public.t_assert(NOT has_function_privilege(r, f, 'EXECUTE'), r || ' can''t call ' || f) FROM unnest(ARRAY['anon', 'authenticated']) r, unnest(ARRAY['public.booking_photos_to_delete()', 'public.booking_photos_deleted(text[])']) f;

SET session_replication_role = replica;
CREATE FUNCTION pg_temp.b(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('99300000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.job(n integer, p_status public.booking_status, p_days integer, p_visit text DEFAULT 'paid') RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  INSERT INTO public.bookings(id, reference, customer_id, address_id, address, pincode, category_id, description, status, preferred_start, preferred_end, visit_payment_status, pro_id, completed_at, closed_at, cancelled_at)
  VALUES (pg_temp.b(n), 'PHOTO-' || n, pg_temp.b(90), pg_temp.b(91), '{}', '411001', (SELECT id FROM public.service_categories LIMIT 1), 'photo test', p_status, now() - interval '90 days', now() - interval '89 days', p_visit, pg_temp.b(92), now() - interval '89 days',
    CASE WHEN p_status = 'closed' THEN now() - make_interval(days => p_days) END, CASE WHEN p_status = 'cancelled' THEN now() - make_interval(days => p_days) END);
  INSERT INTO storage.objects(bucket_id, name, owner, created_at) VALUES ('booking-media', pg_temp.b(n) || '/a.jpg', pg_temp.b(90), now() - interval '90 days');
  INSERT INTO public.booking_attachments(booking_id, kind, storage_path, mime_type, size_bytes, uploaded_by) VALUES (pg_temp.b(n), 'issue', pg_temp.b(n) || '/a.jpg', 'image/jpeg', 1, pg_temp.b(90));
END $$;
CREATE FUNCTION pg_temp.due() RETURNS text LANGUAGE sql AS $$ SELECT coalesce(string_agg(split_part(f, '/', 1), ',' ORDER BY f), '') FROM public.booking_photos_to_delete() f WHERE f LIKE '99300000%' $$;
CREATE FUNCTION pg_temp.ids(VARIADIC n integer[]) RETURNS text LANGUAGE sql AS $$ SELECT string_agg(pg_temp.b(x)::text, ',' ORDER BY x) FROM unnest(n) x $$;

SELECT pg_temp.job(1, 'closed', 8), pg_temp.job(2, 'closed', 6), pg_temp.job(3, 'cancelled', 8), pg_temp.job(4, 'in_progress', 0), pg_temp.job(5, 'closed', 8, 'refund_due'), pg_temp.job(6, 'closed', 8, 'checking'), pg_temp.job(7, 'work_completed', 0);
SELECT public.t_assert(pg_temp.due() = pg_temp.ids(1, 3), 'only jobs over for a week, with no visit charge in question: ' || pg_temp.due());

SELECT pg_temp.job(8, 'closed', 30);
INSERT INTO public.complaints(id, reference, booking_id, customer_id, subject, description, status) VALUES (pg_temp.b(80), 'CMP-PHOTO', pg_temp.b(8), pg_temp.b(90), 'Photo', 'Photo test', 'in_review');
SELECT public.t_assert(pg_temp.due() = pg_temp.ids(1, 3), 'kept while a complaint is open');
UPDATE public.complaints SET status = 'resolved', resolution = 'Settled', resolved_at = now() - interval '2 days' WHERE id = pg_temp.b(80);
SELECT public.t_assert(pg_temp.due() = pg_temp.ids(1, 3), 'and a week after it is settled');
UPDATE public.complaints SET resolved_at = now() - interval '8 days' WHERE id = pg_temp.b(80);
SELECT public.t_assert(pg_temp.due() = pg_temp.ids(1, 3, 8), 'then deleted');

-- Picked, but the request was never sent.
INSERT INTO storage.objects(bucket_id, name, owner, created_at) VALUES ('booking-media', pg_temp.b(20) || '/a.jpg', pg_temp.b(90), now() - interval '8 days'), ('booking-media', pg_temp.b(21) || '/a.jpg', pg_temp.b(90), now() - interval '1 day'),
  ('payment-proofs', pg_temp.b(22) || '/a.jpg', pg_temp.b(90), now() - interval '90 days');
SELECT public.t_assert(pg_temp.due() = pg_temp.ids(1, 3, 8, 20), 'left-over uploads go too, recent ones and payment screenshots stay');

-- The list is only shortened once the file is really gone.
SELECT public.t_assert(public.booking_photos_deleted(ARRAY[pg_temp.b(1) || '/a.jpg']) = 0, 'the file is still there');
DELETE FROM storage.objects WHERE name IN (pg_temp.b(1) || '/a.jpg', pg_temp.b(4) || '/a.jpg');
SELECT public.t_assert(public.booking_photos_deleted(ARRAY[pg_temp.b(1) || '/a.jpg', pg_temp.b(4) || '/a.jpg']) = 1, 'forgotten for the finished job, never for a running one');
SELECT public.t_assert((SELECT count(*) FROM public.booking_attachments WHERE booking_id IN (pg_temp.b(1), pg_temp.b(4))) = 1 AND (SELECT details->>'photos' = '1' FROM public.audit_logs WHERE action = 'booking.photos_deleted' AND entity_id = pg_temp.b(1)), 'and written in the activity log');
SELECT public.t_assert(pg_temp.due() = pg_temp.ids(3, 8, 20), 'not listed twice');

DELETE FROM public.audit_logs WHERE entity_id = pg_temp.b(1);
DELETE FROM public.complaints WHERE id = pg_temp.b(80);
DELETE FROM public.booking_attachments WHERE booking_id::text LIKE '99300000%';
DELETE FROM public.bookings WHERE reference LIKE 'PHOTO-%';
DELETE FROM storage.objects WHERE name LIKE '99300000%';
SET session_replication_role = origin;
