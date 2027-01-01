-- Job photos are small, and are deleted once the job is over.
--
-- Publish the website BEFORE this file: the new website makes photos smaller
-- before sending them, and this file stops accepting big ones.

-- 1. Nothing over 1 MB. The website aims for 500 KB.
UPDATE storage.buckets SET file_size_limit = 1048576 WHERE id = 'booking-media';

-- 2. Files the daily job may delete, at most 200 at a time:
--    * photos of a job closed or cancelled more than 7 days ago. They stay
--      while a complaint is open (and 7 days after it is settled), while a
--      visit charge is being checked or refunded, and while the work is
--      unpaid, for up to 60 days;
--    * photos picked for a request that was never sent, after 7 days.
CREATE FUNCTION public.booking_photos_to_delete() RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'storage' AS $$
  WITH over AS (
    SELECT b.id FROM public.bookings b
    WHERE b.status IN ('closed', 'cancelled') AND coalesce(b.closed_at, b.cancelled_at, b.updated_at) < now() - interval '7 days'
      AND b.visit_payment_status NOT IN ('checking', 'refund_due')
      AND NOT EXISTS (SELECT 1 FROM public.complaints c WHERE c.booking_id = b.id
        AND (c.status IN ('open', 'in_review', 'escalated') OR coalesce(c.resolved_at, c.updated_at) > now() - interval '7 days'))
      AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.booking_id = b.id AND p.amount_payable > p.amount_paid
        AND b.status = 'closed' AND b.closed_at > now() - interval '60 days')
  )
  (SELECT a.storage_path FROM public.booking_attachments a JOIN over ON over.id = a.booking_id
   UNION
   SELECT o.name FROM storage.objects o WHERE o.bucket_id = 'booking-media' AND o.created_at < now() - interval '7 days'
     AND (EXISTS (SELECT 1 FROM over WHERE over.id = public.tt_path_uuid(o.name, 1))
       OR NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = public.tt_path_uuid(o.name, 1))))
  LIMIT 200;
$$;

-- 3. Called after the files are gone. It forgets only photos whose file is
--    really gone, and writes one line per job in the activity log.
CREATE FUNCTION public.booking_photos_deleted(p_paths text[]) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'storage' AS $$
DECLARE r record; v_count integer := 0;
BEGIN
  FOR r IN WITH gone AS (DELETE FROM public.booking_attachments a USING public.bookings b
      WHERE a.storage_path = ANY (p_paths) AND b.id = a.booking_id AND b.status IN ('closed', 'cancelled')
        AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'booking-media' AND o.name = a.storage_path) RETURNING a.booking_id)
    SELECT booking_id, count(*)::integer AS n FROM gone GROUP BY booking_id LOOP
    PERFORM public.tt_audit('booking.photos_deleted', 'bookings', r.booking_id, jsonb_build_object('photos', r.n));
    v_count := v_count + r.n;
  END LOOP;
  RETURN v_count;
END $$;

REVOKE ALL ON FUNCTION public.booking_photos_to_delete(), public.booking_photos_deleted(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_photos_to_delete(), public.booking_photos_deleted(text[]) TO service_role;
