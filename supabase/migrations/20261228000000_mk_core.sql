-- =============================================================================
-- Tap & Toggle marketplace — 1/6 Core tables.
--
-- One business (the operator) runs the platform. Three kinds of user:
--   * customers — anyone signed in; they save addresses and post jobs
--   * Pros      — self-registered tradespeople, approved by staff
--   * staff     — the operator's team; rights come from data-driven roles
--
-- New tables use plural names so they coexist with the v1 tables (customer,
-- job, pro, payment, ...) that already exist in the live project. v1 tables are
-- not touched.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;

DO $$ BEGIN
  CREATE TYPE public.pro_status AS ENUM ('draft', 'pending', 'approved', 'rejected', 'suspended');
  CREATE TYPE public.pro_availability AS ENUM ('available', 'off_duty');
  CREATE TYPE public.pro_document_kind AS ENUM ('id_proof', 'address_proof', 'certificate', 'other');
  CREATE TYPE public.review_state AS ENUM ('pending', 'verified', 'rejected');
  CREATE TYPE public.location_source AS ENUM ('gps', 'map', 'none');
  CREATE TYPE public.pricing_type AS ENUM ('free', 'fixed', 'inspection', 'labour', 'quotation');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- Shared trigger functions
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_touch_updated()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  IF auth.uid() IS NOT NULL THEN NEW.updated_by := auth.uid(); END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.tt_set_created_by()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.created_by IS NULL THEN NEW.created_by := auth.uid(); END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.tt_add_audit_columns_triggers(p_table regclass)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_updated ON %s', p_table);
  EXECUTE format('CREATE TRIGGER trg_touch_updated BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION public.tt_touch_updated()', p_table);
  EXECUTE format('DROP TRIGGER IF EXISTS trg_set_created_by ON %s', p_table);
  EXECUTE format('CREATE TRIGGER trg_set_created_by BEFORE INSERT ON %s FOR EACH ROW EXECUTE FUNCTION public.tt_set_created_by()', p_table);
END $$;

CREATE OR REPLACE FUNCTION public.tt_prevent_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501';
END $$;

-- ---------------------------------------------------------------------------
-- Identity & staff RBAC
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text CHECK (full_name IS NULL OR length(trim(full_name)) BETWEEN 1 AND 120),
  email citext,
  phone text,
  avatar_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid
);
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_phone ON public.profiles(phone);

CREATE TABLE IF NOT EXISTS public.permissions (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]+\.[a-z_]+$'),
  description text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE CHECK (key ~ '^[a-z_]+$'),
  name text NOT NULL,
  description text,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES public.permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE IF NOT EXISTS public.staff_members (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT true,
  title text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid
);

CREATE TABLE IF NOT EXISTS public.staff_roles (
  user_id uuid NOT NULL REFERENCES public.staff_members(user_id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  PRIMARY KEY (user_id, role_id)
);

-- ---------------------------------------------------------------------------
-- Business settings (exactly one row) and holidays
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  business_name text NOT NULL DEFAULT 'Tap & Toggle' CHECK (length(trim(business_name)) BETWEEN 2 AND 80),
  support_phone text,
  support_email citext,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  working_days smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6,7}', -- ISO: 1=Mon .. 7=Sun
  work_start time NOT NULL DEFAULT '08:00',
  work_end time NOT NULL DEFAULT '20:00',
  slot_minutes integer NOT NULL DEFAULT 120 CHECK (slot_minutes IN (30, 60, 90, 120, 180, 240)),
  max_bookings_per_slot integer NOT NULL DEFAULT 25 CHECK (max_bookings_per_slot BETWEEN 1 AND 1000),
  booking_horizon_days integer NOT NULL DEFAULT 14 CHECK (booking_horizon_days BETWEEN 1 AND 90),
  emergency_enabled boolean NOT NULL DEFAULT true,
  cancel_cutoff_hours integer NOT NULL DEFAULT 2 CHECK (cancel_cutoff_hours BETWEEN 0 AND 72),
  reschedule_cutoff_hours integer NOT NULL DEFAULT 2 CHECK (reschedule_cutoff_hours BETWEEN 0 AND 72),
  unclaimed_alert_minutes integer NOT NULL DEFAULT 15 CHECK (unclaimed_alert_minutes BETWEEN 1 AND 1440),
  revisit_offer_minutes integer NOT NULL DEFAULT 60 CHECK (revisit_offer_minutes BETWEEN 5 AND 1440),
  default_radius_km numeric(5,1) NOT NULL DEFAULT 10 CHECK (default_radius_km BETWEEN 1 AND 100),
  max_radius_km numeric(5,1) NOT NULL DEFAULT 30 CHECK (max_radius_km BETWEEN 1 AND 100),
  max_active_jobs_per_pro integer NOT NULL DEFAULT 4 CHECK (max_active_jobs_per_pro BETWEEN 1 AND 50),
  currency text NOT NULL DEFAULT 'INR',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CHECK (work_end > work_start),
  CHECK (working_days <@ '{1,2,3,4,5,6,7}'::smallint[] AND cardinality(working_days) >= 1),
  CHECK (default_radius_km <= max_radius_km)
);
INSERT INTO public.app_settings(id) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.holidays (
  holiday_on date PRIMARY KEY,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 80),
  allows_emergency boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);

-- Counters for human-readable references (TT-2612-0001, CMP-…, RCT-…).
CREATE TABLE IF NOT EXISTS public.ref_counters (
  scope text NOT NULL,
  period text NOT NULL,
  value integer NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, period)
);

-- ---------------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity, entity_id);
DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_append_only BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

CREATE OR REPLACE FUNCTION public.tt_audit(p_action text, p_entity text, p_entity_id uuid, p_details jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.audit_logs(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Where we work: serviceable pincodes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_areas (
  pincode text PRIMARY KEY CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  area_name text NOT NULL CHECK (length(trim(area_name)) BETWEEN 2 AND 80),
  city text NOT NULL CHECK (length(trim(city)) BETWEEN 2 AND 60),
  state text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid
);

-- ---------------------------------------------------------------------------
-- Customer addresses
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Home' CHECK (length(trim(label)) BETWEEN 1 AND 30),
  contact_name text NOT NULL CHECK (length(trim(contact_name)) BETWEEN 1 AND 120),
  contact_phone text NOT NULL CHECK (contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
  line1 text NOT NULL CHECK (length(trim(line1)) BETWEEN 3 AND 200),
  line2 text CHECK (line2 IS NULL OR length(line2) <= 200),
  landmark text CHECK (landmark IS NULL OR length(landmark) <= 120),
  area text NOT NULL CHECK (length(trim(area)) BETWEEN 2 AND 80),
  city text NOT NULL CHECK (length(trim(city)) BETWEEN 2 AND 60),
  state text,
  pincode text NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  lat numeric(9,6) CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),
  lng numeric(9,6) CHECK (lng IS NULL OR lng BETWEEN -180 AND 180),
  location_source public.location_source NOT NULL DEFAULT 'none',
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  CHECK ((lat IS NULL) = (lng IS NULL)),
  CHECK ((lat IS NULL) = (location_source = 'none'))
);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON public.addresses(user_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_addresses_default ON public.addresses(user_id) WHERE is_default AND deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- Service catalogue & pricing
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{2,40}$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 60),
  description text CHECK (description IS NULL OR length(description) <= 300),
  icon text NOT NULL DEFAULT 'wrench',
  display_order integer NOT NULL DEFAULT 0,
  estimated_duration_minutes integer NOT NULL DEFAULT 60 CHECK (estimated_duration_minutes BETWEEN 15 AND 600),
  allow_emergency boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid
);

CREATE TABLE IF NOT EXISTS public.service_subcategories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.service_categories(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 80),
  display_order integer NOT NULL DEFAULT 0,
  is_other boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  UNIQUE (category_id, name)
);

CREATE TABLE IF NOT EXISTS public.service_pricing (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.service_categories(id) ON DELETE CASCADE,
  subcategory_id uuid REFERENCES public.service_subcategories(id) ON DELETE CASCADE,
  pricing_type public.pricing_type NOT NULL,
  amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  notes text CHECK (notes IS NULL OR length(notes) <= 200),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CHECK (pricing_type <> 'free' OR amount = 0),
  CHECK (pricing_type IN ('free', 'quotation') OR amount > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_service_pricing_category ON public.service_pricing(category_id) WHERE subcategory_id IS NULL AND is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_service_pricing_subcategory ON public.service_pricing(subcategory_id) WHERE subcategory_id IS NOT NULL AND is_active;

-- ---------------------------------------------------------------------------
-- Pros
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pros (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (length(trim(full_name)) BETWEEN 2 AND 120),
  phone text NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email citext,
  bio text CHECK (bio IS NULL OR length(bio) <= 600),
  experience_years smallint NOT NULL DEFAULT 0 CHECK (experience_years BETWEEN 0 AND 60),
  photo_path text,
  base_area text CHECK (base_area IS NULL OR length(base_area) <= 120),
  base_pincode text NOT NULL CHECK (base_pincode ~ '^[1-9][0-9]{5}$'),
  base_lat numeric(9,6) CHECK (base_lat IS NULL OR base_lat BETWEEN -90 AND 90),
  base_lng numeric(9,6) CHECK (base_lng IS NULL OR base_lng BETWEEN -180 AND 180),
  radius_km numeric(5,1) NOT NULL DEFAULT 10 CHECK (radius_km BETWEEN 1 AND 100),
  service_pincodes text[] NOT NULL DEFAULT '{}' CHECK (cardinality(service_pincodes) <= 50),
  status public.pro_status NOT NULL DEFAULT 'draft',
  status_note text,
  availability public.pro_availability NOT NULL DEFAULT 'off_duty',
  submitted_at timestamptz,
  approved_at timestamptz,
  approved_by uuid,
  rating_avg numeric(3,2),
  rating_count integer NOT NULL DEFAULT 0,
  jobs_completed integer NOT NULL DEFAULT 0,
  releases_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CHECK ((base_lat IS NULL) = (base_lng IS NULL)),
  CHECK (status NOT IN ('rejected', 'suspended') OR length(trim(coalesce(status_note, ''))) >= 3)
);
CREATE INDEX IF NOT EXISTS idx_pros_status ON public.pros(status);

CREATE TABLE IF NOT EXISTS public.pro_skills (
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.service_categories(id) ON DELETE CASCADE,
  PRIMARY KEY (pro_id, category_id)
);
CREATE INDEX IF NOT EXISTS idx_pro_skills_category ON public.pro_skills(category_id);

CREATE TABLE IF NOT EXISTS public.pro_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE CASCADE,
  kind public.pro_document_kind NOT NULL,
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  state public.review_state NOT NULL DEFAULT 'pending',
  review_note text,
  reviewed_at timestamptz,
  reviewed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pro_documents_pro ON public.pro_documents(pro_id);

CREATE TABLE IF NOT EXISTS public.pro_leaves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE CASCADE,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  reason text CHECK (reason IS NULL OR length(reason) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  CHECK (ends_on >= starts_on),
  CHECK (ends_on - starts_on <= 60)
);
CREATE INDEX IF NOT EXISTS idx_pro_leaves_pro ON public.pro_leaves(pro_id, starts_on);

SELECT count(public.tt_add_audit_columns_triggers(t::regclass)) AS triggers_added FROM unnest(ARRAY[
  'public.profiles', 'public.roles', 'public.staff_members', 'public.service_areas', 'public.addresses',
  'public.service_categories', 'public.service_subcategories', 'public.service_pricing', 'public.pros'
]) AS t;

DROP TRIGGER IF EXISTS trg_touch_updated ON public.app_settings;
CREATE TRIGGER trg_touch_updated BEFORE UPDATE ON public.app_settings FOR EACH ROW EXECUTE FUNCTION public.tt_touch_updated();
