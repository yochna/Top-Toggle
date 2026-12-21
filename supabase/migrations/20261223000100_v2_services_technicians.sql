-- =============================================================================
-- Tap & Toggle v2 — 2/5 Service catalogue, pricing, vendors, technicians.
--
-- Catalogue rows with society_id NULL are platform templates; they are copied
-- into a society when it is created (see tt_seed_society). Societies only ever
-- read and edit their own copies.
--
-- Spec deviation (documented in docs/ARCHITECTURE.md): per-category booking
-- configuration lives in columns on service_categories instead of a separate
-- society_service_configurations table, because categories are already
-- society-scoped. Technician assignments live in booking_assignments.
-- =============================================================================

DO $$ BEGIN
  CREATE TYPE public.pricing_type AS ENUM ('free', 'fixed', 'inspection', 'labour', 'quotation');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.service_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid REFERENCES public.societies(id) ON DELETE CASCADE,
  template_id uuid REFERENCES public.service_categories(id) ON DELETE SET NULL,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9-]{2,40}$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 60),
  description text,
  icon text NOT NULL DEFAULT 'wrench', -- lucide icon name, validated in app
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  resident_visible boolean NOT NULL DEFAULT true,
  estimated_duration_minutes integer NOT NULL DEFAULT 60 CHECK (estimated_duration_minutes BETWEEN 15 AND 720),
  allow_urgent boolean NOT NULL DEFAULT true,
  allow_emergency boolean NOT NULL DEFAULT false,
  requires_photo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_service_categories_society_slug ON public.service_categories(society_id, slug) WHERE society_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_service_categories_template_slug ON public.service_categories(slug) WHERE society_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_service_categories_society ON public.service_categories(society_id, display_order);

CREATE TABLE IF NOT EXISTS public.service_subcategories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid REFERENCES public.societies(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.service_categories(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 80),
  description text,
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  is_other boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  UNIQUE (category_id, name)
);
CREATE INDEX IF NOT EXISTS idx_service_subcategories_society ON public.service_subcategories(society_id);
CREATE INDEX IF NOT EXISTS idx_service_subcategories_category ON public.service_subcategories(category_id, display_order);

-- Optional finer-grained bookable items (e.g. "Ceiling fan installation").
CREATE TABLE IF NOT EXISTS public.service_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  subcategory_id uuid NOT NULL REFERENCES public.service_subcategories(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  UNIQUE (subcategory_id, name)
);
CREATE INDEX IF NOT EXISTS idx_service_items_society ON public.service_items(society_id);

-- Pricing rule. Exactly one target (category, subcategory or item).
-- The most specific active rule wins (item > subcategory > category).
CREATE TABLE IF NOT EXISTS public.service_pricing (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.service_categories(id) ON DELETE CASCADE,
  subcategory_id uuid REFERENCES public.service_subcategories(id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.service_items(id) ON DELETE CASCADE,
  pricing_type public.pricing_type NOT NULL,
  amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  unit_label text, -- e.g. "per hour" for labour
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CHECK (num_nonnulls(category_id, subcategory_id, item_id) = 1),
  CHECK (pricing_type <> 'free' OR amount = 0),
  CHECK (pricing_type IN ('free', 'quotation') OR amount > 0)
);
CREATE INDEX IF NOT EXISTS idx_service_pricing_society ON public.service_pricing(society_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_service_pricing_category ON public.service_pricing(category_id) WHERE is_active AND category_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_service_pricing_subcategory ON public.service_pricing(subcategory_id) WHERE is_active AND subcategory_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_service_pricing_item ON public.service_pricing(item_id) WHERE is_active AND item_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Vendors & technicians
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
  contact_person text,
  phone text CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$'),
  email citext,
  gstin text CHECK (gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_vendors_society ON public.vendors(society_id);

CREATE TABLE IF NOT EXISTS public.technicians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  member_id uuid REFERENCES public.society_members(id) ON DELETE SET NULL,
  vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL,
  kind public.technician_kind NOT NULL DEFAULT 'staff',
  full_name text NOT NULL CHECK (length(trim(full_name)) BETWEEN 2 AND 120),
  phone text NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email citext,
  availability public.availability_status NOT NULL DEFAULT 'available',
  availability_overridden_by uuid,
  availability_updated_at timestamptz,
  max_jobs_per_day integer NOT NULL DEFAULT 8 CHECK (max_jobs_per_day BETWEEN 1 AND 50),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  CHECK (kind = 'vendor' OR vendor_id IS NULL),
  UNIQUE (society_id, phone)
);
CREATE INDEX IF NOT EXISTS idx_technicians_society ON public.technicians(society_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_technicians_member ON public.technicians(member_id) WHERE member_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.technician_skills (
  technician_id uuid NOT NULL REFERENCES public.technicians(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.service_categories(id) ON DELETE CASCADE,
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (technician_id, category_id)
);
CREATE INDEX IF NOT EXISTS idx_technician_skills_category ON public.technician_skills(category_id);

-- Weekly working pattern. No rows = follows society working hours.
CREATE TABLE IF NOT EXISTS public.technician_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  technician_id uuid NOT NULL REFERENCES public.technicians(id) ON DELETE CASCADE,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  start_time time NOT NULL,
  end_time time NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_time > start_time),
  UNIQUE (technician_id, day_of_week, start_time)
);

CREATE TABLE IF NOT EXISTS public.technician_leaves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  technician_id uuid NOT NULL REFERENCES public.technicians(id) ON DELETE CASCADE,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  CHECK (ends_on >= starts_on)
);
CREATE INDEX IF NOT EXISTS idx_technician_leaves_tech ON public.technician_leaves(technician_id, starts_on);

-- Same-society guards for cross-table references that RLS alone cannot enforce.
CREATE OR REPLACE FUNCTION public.tt_assert_same_society()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ok boolean := true;
BEGIN
  IF TG_TABLE_NAME = 'service_subcategories' THEN
    SELECT (c.society_id IS NOT DISTINCT FROM NEW.society_id) INTO v_ok FROM public.service_categories c WHERE c.id = NEW.category_id;
  ELSIF TG_TABLE_NAME = 'service_items' THEN
    SELECT (s.society_id = NEW.society_id) INTO v_ok FROM public.service_subcategories s WHERE s.id = NEW.subcategory_id;
  ELSIF TG_TABLE_NAME = 'service_pricing' THEN
    v_ok := coalesce((SELECT society_id = NEW.society_id FROM public.service_categories WHERE id = NEW.category_id), true)
        AND coalesce((SELECT society_id = NEW.society_id FROM public.service_subcategories WHERE id = NEW.subcategory_id), true)
        AND coalesce((SELECT society_id = NEW.society_id FROM public.service_items WHERE id = NEW.item_id), true);
  ELSIF TG_TABLE_NAME = 'technicians' THEN
    v_ok := coalesce((SELECT society_id = NEW.society_id FROM public.society_members WHERE id = NEW.member_id), true)
        AND coalesce((SELECT society_id = NEW.society_id FROM public.vendors WHERE id = NEW.vendor_id), true);
  ELSIF TG_TABLE_NAME = 'technician_skills' THEN
    v_ok := (SELECT society_id = NEW.society_id FROM public.technicians WHERE id = NEW.technician_id)
        AND (SELECT society_id = NEW.society_id FROM public.service_categories WHERE id = NEW.category_id);
  ELSIF TG_TABLE_NAME IN ('technician_availability', 'technician_leaves') THEN
    v_ok := (SELECT society_id = NEW.society_id FROM public.technicians WHERE id = NEW.technician_id);
  ELSIF TG_TABLE_NAME = 'floors' THEN
    v_ok := (SELECT society_id = NEW.society_id FROM public.buildings WHERE id = NEW.building_id);
  ELSIF TG_TABLE_NAME = 'apartments' THEN
    v_ok := (SELECT society_id = NEW.society_id FROM public.buildings WHERE id = NEW.building_id)
        AND coalesce((SELECT society_id = NEW.society_id AND building_id = NEW.building_id FROM public.floors WHERE id = NEW.floor_id), true);
  ELSIF TG_TABLE_NAME = 'apartment_residents' THEN
    v_ok := (SELECT society_id = NEW.society_id FROM public.apartments WHERE id = NEW.apartment_id)
        AND coalesce((SELECT society_id = NEW.society_id FROM public.society_members WHERE id = NEW.member_id), true);
  END IF;
  IF NOT coalesce(v_ok, false) THEN
    RAISE EXCEPTION 'cross-society reference rejected on %', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['service_subcategories','service_items','service_pricing','technicians','technician_skills',
                           'technician_availability','technician_leaves','floors','apartments','apartment_residents']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_same_society ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg_same_society BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tt_assert_same_society()', t);
  END LOOP;
END $$;

SELECT count(public.tt_add_audit_columns_triggers(t::regclass)) AS triggers_added FROM unnest(ARRAY[
  'public.service_categories', 'public.service_subcategories', 'public.service_items', 'public.service_pricing',
  'public.vendors', 'public.technicians'
]) AS t;
