-- =============================================================================
-- Tap & Toggle v2 — 1/5 Core: extensions, enums, platform, identity, RBAC,
-- society structure, settings, audit.
--
-- v2 tables use plural names so they coexist with the v1 tables (society,
-- customer, job, pro, payment, ...) already present in this project. v1 tables
-- are not touched by these migrations.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.society_status AS ENUM ('onboarding', 'active', 'suspended', 'deactivated');
  CREATE TYPE public.member_status AS ENUM ('invited', 'active', 'inactive');
  CREATE TYPE public.occupancy_type AS ENUM ('owner', 'tenant', 'family_member', 'other');
  CREATE TYPE public.residency_status AS ENUM ('active', 'former');
  CREATE TYPE public.technician_kind AS ENUM ('staff', 'vendor');
  CREATE TYPE public.availability_status AS ENUM ('available', 'busy', 'on_leave', 'off_duty');
  CREATE TYPE public.subscription_status AS ENUM ('trial', 'active', 'past_due', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- Shared trigger functions
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tt_touch_updated()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  IF auth.uid() IS NOT NULL THEN
    NEW.updated_by := auth.uid();
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.tt_set_created_by()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.created_by IS NULL THEN NEW.created_by := auth.uid(); END IF;
  RETURN NEW;
END $$;

-- Helper to attach both triggers to a table in one call.
CREATE OR REPLACE FUNCTION public.tt_add_audit_columns_triggers(p_table regclass)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_updated ON %s', p_table);
  EXECUTE format('CREATE TRIGGER trg_touch_updated BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION public.tt_touch_updated()', p_table);
  EXECUTE format('DROP TRIGGER IF EXISTS trg_set_created_by ON %s', p_table);
  EXECUTE format('CREATE TRIGGER trg_set_created_by BEFORE INSERT ON %s FOR EACH ROW EXECUTE FUNCTION public.tt_set_created_by()', p_table);
END $$;

-- ---------------------------------------------------------------------------
-- Platform
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  max_apartments integer CHECK (max_apartments IS NULL OR max_apartments > 0),
  price_monthly numeric(12,2) NOT NULL DEFAULT 0 CHECK (price_monthly >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid
);

CREATE TABLE IF NOT EXISTS public.societies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
  -- Short code used in booking references, e.g. GVR -> GVR-2612-0001
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{2,8}$'),
  address_line text,
  city text,
  state text,
  pincode text CHECK (pincode IS NULL OR pincode ~ '^[1-9][0-9]{5}$'),
  contact_email citext,
  contact_phone text,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  status public.society_status NOT NULL DEFAULT 'onboarding',
  logo_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_societies_status ON public.societies(status);

CREATE TABLE IF NOT EXISTS public.society_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id),
  status public.subscription_status NOT NULL DEFAULT 'trial',
  starts_on date NOT NULL DEFAULT current_date,
  ends_on date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX IF NOT EXISTS idx_society_subscriptions_society ON public.society_subscriptions(society_id);
-- At most one live subscription per society.
CREATE UNIQUE INDEX IF NOT EXISTS uq_society_subscriptions_live
  ON public.society_subscriptions(society_id) WHERE status IN ('trial', 'active', 'past_due');

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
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

CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);

-- ---------------------------------------------------------------------------
-- Membership & RBAC
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.society_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status public.member_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  UNIQUE (society_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_society_members_user ON public.society_members(user_id);
CREATE INDEX IF NOT EXISTS idx_society_members_society ON public.society_members(society_id);

CREATE TABLE IF NOT EXISTS public.permissions (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]+\.[a-z_]+$'),
  description text NOT NULL
);

-- Roles with society_id NULL are platform templates. Each society gets its own
-- copy on creation so a society admin can tune (e.g.) helpdesk permissions
-- without affecting other societies.
CREATE TABLE IF NOT EXISTS public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid REFERENCES public.societies(id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key ~ '^[a-z_]+$'),
  name text NOT NULL,
  description text,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_society_key ON public.roles(society_id, key) WHERE society_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_template_key ON public.roles(key) WHERE society_id IS NULL;

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES public.permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.society_members(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  UNIQUE (member_id, role_id)
);
CREATE INDEX IF NOT EXISTS idx_user_roles_society ON public.user_roles(society_id);

-- A role must belong to the same society as the membership it is granted on.
CREATE OR REPLACE FUNCTION public.tt_user_roles_same_society()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.society_members m WHERE m.id = NEW.member_id AND m.society_id = NEW.society_id) THEN
    RAISE EXCEPTION 'member does not belong to society' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.roles r WHERE r.id = NEW.role_id AND r.society_id = NEW.society_id) THEN
    RAISE EXCEPTION 'role does not belong to society' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_user_roles_same_society ON public.user_roles;
CREATE TRIGGER trg_user_roles_same_society BEFORE INSERT OR UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.tt_user_roles_same_society();

-- ---------------------------------------------------------------------------
-- Society structure: society -> building -> floor -> apartment -> residents
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.buildings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  code text,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  UNIQUE (society_id, name)
);
CREATE INDEX IF NOT EXISTS idx_buildings_society ON public.buildings(society_id);

CREATE TABLE IF NOT EXISTS public.floors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  building_id uuid NOT NULL REFERENCES public.buildings(id) ON DELETE CASCADE,
  level integer NOT NULL CHECK (level BETWEEN -5 AND 200),
  label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  UNIQUE (building_id, level)
);
CREATE INDEX IF NOT EXISTS idx_floors_society ON public.floors(society_id);

CREATE TABLE IF NOT EXISTS public.apartments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  building_id uuid NOT NULL REFERENCES public.buildings(id) ON DELETE CASCADE,
  floor_id uuid REFERENCES public.floors(id) ON DELETE SET NULL,
  number text NOT NULL CHECK (length(trim(number)) BETWEEN 1 AND 20),
  is_occupied boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  UNIQUE (building_id, number)
);
CREATE INDEX IF NOT EXISTS idx_apartments_society ON public.apartments(society_id);
CREATE INDEX IF NOT EXISTS idx_apartments_building ON public.apartments(building_id);

-- Residents may be listed (e.g. by CSV import) before they have an account.
-- member_id is linked automatically when a user signs in with a matching
-- email or phone (see tt_link_resident_roster).
CREATE TABLE IF NOT EXISTS public.apartment_residents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  apartment_id uuid NOT NULL REFERENCES public.apartments(id) ON DELETE CASCADE,
  member_id uuid REFERENCES public.society_members(id) ON DELETE SET NULL,
  full_name text NOT NULL CHECK (length(trim(full_name)) BETWEEN 1 AND 120),
  email citext,
  phone text CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$'),
  occupancy public.occupancy_type NOT NULL DEFAULT 'owner',
  is_primary boolean NOT NULL DEFAULT false,
  status public.residency_status NOT NULL DEFAULT 'active',
  moved_in_on date,
  moved_out_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CHECK (email IS NOT NULL OR phone IS NOT NULL),
  CHECK (moved_out_on IS NULL OR moved_in_on IS NULL OR moved_out_on >= moved_in_on)
);
CREATE INDEX IF NOT EXISTS idx_apartment_residents_society ON public.apartment_residents(society_id);
CREATE INDEX IF NOT EXISTS idx_apartment_residents_apartment ON public.apartment_residents(apartment_id);
CREATE INDEX IF NOT EXISTS idx_apartment_residents_member ON public.apartment_residents(member_id);
CREATE INDEX IF NOT EXISTS idx_apartment_residents_email ON public.apartment_residents(email) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_apartment_residents_phone ON public.apartment_residents(phone) WHERE status = 'active';
-- The same person cannot be listed twice as an active resident of one flat.
CREATE UNIQUE INDEX IF NOT EXISTS uq_apartment_residents_email
  ON public.apartment_residents(apartment_id, email) WHERE status = 'active' AND email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_apartment_residents_phone
  ON public.apartment_residents(apartment_id, phone) WHERE status = 'active' AND phone IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Society settings (one row per society) and holidays
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.society_settings (
  society_id uuid PRIMARY KEY REFERENCES public.societies(id) ON DELETE CASCADE,
  working_days smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6}', -- ISO: 1=Mon .. 7=Sun
  work_start time NOT NULL DEFAULT '09:00',
  work_end time NOT NULL DEFAULT '19:00',
  slot_minutes integer NOT NULL DEFAULT 120 CHECK (slot_minutes IN (30, 60, 90, 120, 180, 240)),
  max_bookings_per_slot integer NOT NULL DEFAULT 4 CHECK (max_bookings_per_slot BETWEEN 1 AND 100),
  booking_horizon_days integer NOT NULL DEFAULT 14 CHECK (booking_horizon_days BETWEEN 1 AND 90),
  emergency_enabled boolean NOT NULL DEFAULT true,
  emergency_contact_phone text,
  cancel_cutoff_hours integer NOT NULL DEFAULT 2 CHECK (cancel_cutoff_hours BETWEEN 0 AND 72),
  reschedule_cutoff_hours integer NOT NULL DEFAULT 2 CHECK (reschedule_cutoff_hours BETWEEN 0 AND 72),
  share_bookings_with_household boolean NOT NULL DEFAULT true,
  technicians_set_own_availability boolean NOT NULL DEFAULT true,
  currency text NOT NULL DEFAULT 'INR',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CHECK (work_end > work_start),
  CHECK (working_days <@ '{1,2,3,4,5,6,7}'::smallint[] AND cardinality(working_days) >= 1)
);

CREATE TABLE IF NOT EXISTS public.society_holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  holiday_on date NOT NULL,
  name text NOT NULL,
  allows_emergency boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  UNIQUE (society_id, holiday_on)
);

-- Per-society counters for human-readable references (bookings, complaints, receipts).
CREATE TABLE IF NOT EXISTS public.society_counters (
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  scope text NOT NULL,
  period text NOT NULL,
  value integer NOT NULL DEFAULT 0,
  PRIMARY KEY (society_id, scope, period)
);

-- ---------------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  society_id uuid, -- deliberately no FK: audit history outlives the society row
  actor_id uuid,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_society_created ON public.audit_logs(society_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity, entity_id);

CREATE OR REPLACE FUNCTION public.tt_audit(
  p_society_id uuid, p_action text, p_entity text, p_entity_id uuid, p_details jsonb DEFAULT '{}'::jsonb
) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.audit_logs(society_id, actor_id, action, entity, entity_id, details)
  VALUES (p_society_id, auth.uid(), p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb));
$$;

-- Append-only guard. Deletes are allowed only when cascaded from a parent row
-- (trigger depth > 1), e.g. a society being hard-deleted by the platform.
CREATE OR REPLACE FUNCTION public.tt_prevent_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501';
END $$;
DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_append_only BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

-- ---------------------------------------------------------------------------
-- updated_at / created_by triggers
-- ---------------------------------------------------------------------------
SELECT count(public.tt_add_audit_columns_triggers(t::regclass)) AS triggers_added FROM unnest(ARRAY[
  'public.subscription_plans', 'public.societies', 'public.society_subscriptions', 'public.profiles',
  'public.society_members', 'public.roles', 'public.buildings', 'public.floors', 'public.apartments',
  'public.apartment_residents', 'public.society_settings'
]) AS t;
