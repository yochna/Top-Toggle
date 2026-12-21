-- Config tables that staff edit directly under RLS are audited by trigger.
-- Uses helpers t_expect / t_assert from 10_marketplace_flow.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;

\set boss '''30000000-0000-0000-0000-000000000001'''
\set cust '''30000000-0000-0000-0000-000000000002'''

INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (:boss, 'boss@tt.test', now()), (:cust, 'cust@tt.test', now());
INSERT INTO public.staff_members(user_id) VALUES (:boss);
INSERT INTO public.staff_roles(user_id, role_id) SELECT :boss, id FROM public.roles WHERE key = 'super_admin';

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :boss, false);
SELECT unclaimed_alert_minutes AS old_min FROM public.app_settings \gset
UPDATE public.app_settings SET unclaimed_alert_minutes = :old_min + 1;
INSERT INTO public.holidays(holiday_on, name) VALUES (current_date + 40, 'Test holiday');
DELETE FROM public.holidays WHERE holiday_on = current_date + 40;

SELECT public.t_assert(
  (SELECT (details->'unclaimed_alert_minutes'->>'to')::int FROM public.audit_logs
     WHERE action = 'app_settings.update' AND actor_id = :boss ORDER BY created_at DESC LIMIT 1) = :old_min + 1,
  'settings change audited with from/to');
SELECT public.t_assert(
  (SELECT count(*) FROM public.audit_logs WHERE entity = 'holidays' AND actor_id = :boss) = 2,
  'holiday insert and delete audited');

-- A no-op update writes nothing.
SELECT count(*) AS before FROM public.audit_logs \gset
UPDATE public.app_settings SET unclaimed_alert_minutes = unclaimed_alert_minutes;
SELECT public.t_assert((SELECT count(*) FROM public.audit_logs) = :before, 'no-op update not audited');

-- Customers cannot change settings, so no audit row appears for them.
SELECT set_config('request.jwt.claim.sub', :cust, false);
UPDATE public.app_settings SET unclaimed_alert_minutes = 99;
SELECT public.t_assert((SELECT count(*) FROM public.audit_logs) = 0, 'customer cannot read audit');
RESET ROLE;
SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.audit_logs WHERE actor_id = :cust), 'customer update blocked by RLS');
SELECT public.t_assert((SELECT unclaimed_alert_minutes FROM public.app_settings) = :old_min + 1, 'setting unchanged by customer');

-- The trigger function cannot be called directly.
SELECT public.t_assert(NOT has_function_privilege('authenticated', 'public.tt_audit_row()', 'EXECUTE'), 'trigger fn not executable');
\echo '  config audit trigger: ok'
