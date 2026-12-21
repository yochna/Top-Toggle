-- Technician self-service: the contact for a job they have accepted, and
-- their own availability status. Both are narrow SECURITY DEFINER RPCs so the
-- broader tables (apartment_residents, technicians) stay closed to technicians.

-- Name and phone of the resident who raised the booking, only while the caller
-- holds an accepted assignment on it and the job is still open.
CREATE OR REPLACE FUNCTION public.job_contact(p_booking_id uuid)
RETURNS TABLE (full_name text, phone text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings%ROWTYPE;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_booking_id;
  IF NOT FOUND OR b.status IN ('closed', 'cancelled') THEN RETURN; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.booking_assignments a
    WHERE a.booking_id = b.id AND a.status = 'accepted'
      AND a.technician_id = public.current_technician_id(b.society_id)
  ) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT r.full_name, r.phone FROM public.apartment_residents r
    WHERE r.member_id = b.resident_member_id AND r.apartment_id = b.apartment_id
    ORDER BY (r.status = 'active') DESC
    LIMIT 1;
END $$;
REVOKE ALL ON FUNCTION public.job_contact(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_contact(uuid) TO authenticated;

-- A technician sets their own status (not on_leave: leave is recorded by the office).
CREATE OR REPLACE FUNCTION public.set_my_availability(p_society_id uuid, p_status public.availability_status)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_tech uuid := public.current_technician_id(p_society_id);
BEGIN
  IF v_tech IS NULL THEN
    RAISE EXCEPTION 'You are not an active technician in this society.' USING ERRCODE = '42501';
  END IF;
  IF NOT coalesce((SELECT technicians_set_own_availability FROM public.society_settings WHERE society_id = p_society_id), false) THEN
    RAISE EXCEPTION 'Your society office manages availability. Ask them to change it.' USING ERRCODE = '42501';
  END IF;
  IF p_status = 'on_leave' THEN
    RAISE EXCEPTION 'Ask the office to record leave.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.technicians
     SET availability = p_status, availability_overridden_by = NULL, availability_updated_at = now(), updated_by = auth.uid()
   WHERE id = v_tech;
END $$;
REVOKE ALL ON FUNCTION public.set_my_availability(uuid, public.availability_status) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_availability(uuid, public.availability_status) TO authenticated;
