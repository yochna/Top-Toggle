-- Area names served, for the public landing page. Names and cities only:
-- pincodes stay behind check_pincode().
CREATE OR REPLACE FUNCTION public.served_areas()
RETURNS TABLE (area_name text, city text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT a.area_name, a.city FROM public.service_areas a WHERE a.is_active ORDER BY a.city, a.area_name;
$$;
REVOKE ALL ON FUNCTION public.served_areas() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.served_areas() TO anon, authenticated;
