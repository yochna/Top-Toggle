-- Launch catalogue, taken from the v1 site's public rate card (plumbing and
-- electrical, NIBM area). Business data, not schema: staff can change all of
-- it in /admin/services and /admin/areas. Safe to re-run.
--
-- Fixed-price issues get a fixed price. Variable jobs fall back to the
-- category's ₹199 visit charge; the Pro then sends an estimate for the work.
BEGIN;

-- Only plumbing and electrical are offered at launch; other categories stay
-- in the catalogue, hidden.
UPDATE public.service_categories SET is_active = (slug IN ('plumber', 'electrician'));
UPDATE public.service_categories SET display_order = 1 WHERE slug = 'plumber';
UPDATE public.service_categories SET display_order = 2 WHERE slug = 'electrician';

-- Hide the generic seeded issues (keep "Something else").
UPDATE public.service_subcategories s SET is_active = false
FROM public.service_categories c
WHERE c.id = s.category_id AND c.slug IN ('plumber', 'electrician') AND NOT s.is_other;

CREATE TEMP TABLE tt_rates(cat text, name text, ord int, fixed numeric) ON COMMIT DROP;
INSERT INTO tt_rates VALUES
  ('plumber', 'Leaking tap repair', 1, 150),
  ('plumber', 'Tap replacement', 2, 250),
  ('plumber', 'Wash basin fitting or repair', 3, 250),
  ('plumber', 'Blocked drain or sink', 4, 400),
  ('plumber', 'Flush cistern repair', 5, 200),
  ('plumber', 'Geyser or RO piping', 6, NULL),
  ('plumber', 'Water motor or pump', 7, NULL),
  ('electrician', 'Switch or socket replacement', 1, 120),
  ('electrician', 'Switchboard fault', 2, 250),
  ('electrician', 'MCB tripping or replacement', 3, 150),
  ('electrician', 'Ceiling fan fitting or service', 4, 200),
  ('electrician', 'Light or batten point fitting', 5, 150),
  ('electrician', 'Concealed wiring or short circuit', 6, NULL),
  ('electrician', 'Inverter point or backup wiring', 7, NULL);

INSERT INTO public.service_subcategories(category_id, name, display_order, is_active)
SELECT c.id, r.name, r.ord, true FROM tt_rates r JOIN public.service_categories c ON c.slug = r.cat
ON CONFLICT (category_id, name) DO UPDATE SET is_active = true, display_order = EXCLUDED.display_order;

-- "Something else" last.
UPDATE public.service_subcategories s SET display_order = 99, is_active = true
FROM public.service_categories c
WHERE c.id = s.category_id AND c.slug IN ('plumber', 'electrician') AND s.is_other;

-- Fixed prices per issue (replace any active price).
UPDATE public.service_pricing p SET is_active = false
FROM tt_rates r JOIN public.service_categories c ON c.slug = r.cat
JOIN public.service_subcategories s ON s.category_id = c.id AND s.name = r.name
WHERE p.subcategory_id = s.id AND p.is_active;
INSERT INTO public.service_pricing(category_id, subcategory_id, pricing_type, amount)
SELECT c.id, s.id, 'fixed', r.fixed FROM tt_rates r
JOIN public.service_categories c ON c.slug = r.cat
JOIN public.service_subcategories s ON s.category_id = c.id AND s.name = r.name
WHERE r.fixed IS NOT NULL;

-- ₹199 visit charge for everything without a fixed price.
UPDATE public.service_pricing p SET is_active = false
FROM public.service_categories c
WHERE p.category_id = c.id AND p.subcategory_id IS NULL AND p.is_active AND c.slug IN ('plumber', 'electrician');
INSERT INTO public.service_pricing(category_id, pricing_type, amount, notes)
SELECT id, 'inspection', 199, 'Visit and diagnosis. Work beyond it is quoted for your approval.'
FROM public.service_categories WHERE slug IN ('plumber', 'electrician');

-- Launch areas (v1 served NIBM, Nyati, Sus and NIBM Phase 1-2, Pune).
-- Verify these pincodes against your societies before launch.
INSERT INTO public.service_areas(pincode, area_name, city, state) VALUES
  ('411048', 'NIBM / Kondhwa', 'Pune', 'Maharashtra'),
  ('411060', 'Mohammadwadi / Nyati', 'Pune', 'Maharashtra'),
  ('411021', 'Sus', 'Pune', 'Maharashtra'),
  ('410405', 'Kharadi', 'Pune', 'Maharashtra'),
  ('411001', 'Camp', 'Pune', 'Maharashtra')
ON CONFLICT (pincode) DO UPDATE SET is_active = true;

COMMIT;
