-- Asking to be a society admin gives nothing. Our team's yes gives exactly that society.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set own '''97000000-0000-0000-0000-000000000001'''
\set sup '''97000000-0000-0000-0000-000000000002'''
\set a '''97000000-0000-0000-0000-000000000003'''
\set b '''97000000-0000-0000-0000-000000000004'''
\set c '''97000000-0000-0000-0000-000000000005'''
\set nomail '''97000000-0000-0000-0000-000000000006'''
INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x.id::uuid, x.mail, x.ok FROM (VALUES (:own, 'own@sr.test', now()), (:sup, 'sup@sr.test', now()), (:a, 'a@sr.test', now()), (:b, 'b@sr.test', now()), (:c, 'c@sr.test', now()), (:nomail, 'n@sr.test', NULL)) x(id, mail, ok);
INSERT INTO public.staff_members(user_id) VALUES (:own), (:sup);
INSERT INTO public.staff_roles(user_id, role_id) SELECT :own, id FROM public.roles WHERE key = 'super_admin';
INSERT INTO public.staff_roles(user_id, role_id) SELECT :sup, id FROM public.roles WHERE key = 'support';
INSERT INTO public.society(name, area, city, pincode, is_active) VALUES ('Known Park', 'Ask', 'Pune', '411097', true) RETURNING id AS known \gset
INSERT INTO public.society(name, area, city, pincode, is_active) VALUES ('Closed Park', 'Ask', 'Pune', '411097', false) RETURNING id AS closed \gset
CREATE FUNCTION pg_temp.req(p_user uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$ SELECT id FROM public.society_access_requests WHERE user_id = p_user ORDER BY created_at DESC, id LIMIT 1 $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

SET ROLE anon;
SELECT public.t_expect('SELECT public.request_society_access(NULL, ''X Park'', ''Ask'', ''Pune'', ''411097'', ''Me'', ''Chair'', ''+919897000001'')', '42501', 'a visitor asks');
SELECT public.t_expect('SELECT count(*) FROM public.society_access_requests', '42501', 'a visitor reads requests');
RESET ROLE; SET ROLE authenticated;
\set ask 'SELECT public.request_society_access(NULL, ''New Park'', ''Ask'', ''Pune'', ''411097'', ''Asha'', ''Chairperson'', ''+919897000001'')'
SELECT public.t_as(:own); SELECT public.t_refuse(:'ask', 'separate account', 'staff ask');
SELECT public.t_as(:nomail); SELECT public.t_refuse(:'ask', 'Confirm your email', 'unconfirmed email asks');
SELECT public.t_as(:a);
SELECT public.t_refuse('SELECT public.request_society_access(NULL, ''New Park'', ''Ask'', ''Pune'', ''41'', ''Asha'', ''Chair'', ''+919897000001'')', 'pincode', 'bad pincode');
SELECT public.t_refuse(format('SELECT public.request_society_access(%L, NULL, NULL, NULL, NULL, ''Asha'', ''Chair'', ''+919897000001'')', :'closed'), 'Choose your society', 'a closed society');
:ask;
SELECT public.t_refuse(:'ask', 'already asked', 'asks twice');
RESET ROLE; SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.society_admins WHERE user_id = :a) AND NOT EXISTS (SELECT 1 FROM public.society WHERE name = 'New Park'), 'asking gives no rights and adds no society'); SET ROLE authenticated;
SELECT public.t_expect('UPDATE public.society_access_requests SET status = ''approved''', '42501', 'approves it by hand');
SELECT public.t_expect(format('SELECT public.decide_society_access(%L, true)', pg_temp.req(:a)), '42501', 'approves their own');
SELECT public.t_expect('SELECT public.society_access_waiting()', '42501', 'reads the waiting list');
SELECT public.t_as(:b); SELECT public.t_assert((SELECT count(*) = 0 FROM public.society_access_requests), 'nobody sees another person''s request');
SELECT public.t_as(:sup); SELECT public.t_expect(format('SELECT public.decide_society_access(%L, true)', pg_temp.req(:a)), '42501', 'support approves');

SELECT public.t_as(:own);
SELECT public.t_assert((SELECT j->0->>'email' = 'a@sr.test' AND (j->0->>'is_new')::boolean FROM public.society_access_waiting() j), 'our team sees who asked');
SELECT public.decide_society_access(pg_temp.req(:a), true);
SELECT public.t_refuse(format('SELECT public.decide_society_access(%L, true)', pg_temp.req(:a)), 'already been answered', 'answers twice');
RESET ROLE;
SELECT public.t_assert((SELECT count(*) = 1 FROM public.society s JOIN public.society_admins x ON x.society_id = s.id AND x.is_active WHERE s.name = 'New Park' AND s.is_active AND x.user_id = :a), 'one yes adds the society and its admin');
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.notifications WHERE user_id = :own AND event = 'society.access_requested') AND EXISTS (SELECT 1 FROM public.notifications WHERE user_id = :a AND event = 'society.admin_added'), 'both sides are told');

-- No, with a reason; then the same society typed by hand joins the one we have.
SET ROLE authenticated;
SELECT public.t_as(:b); SELECT public.request_society_access(:'known', NULL, NULL, NULL, NULL, 'Bo', 'Manager', '+919897000002');
SELECT public.t_as(:own);
SELECT public.t_refuse(format('SELECT public.decide_society_access(%L, false, '''')', pg_temp.req(:b)), 'reason', 'a no without a reason');
SELECT public.decide_society_access(pg_temp.req(:b), false, 'Please call us first');
SELECT public.t_as(:b);
SELECT public.t_assert((SELECT status = 'rejected' AND reason = 'Please call us first' FROM public.society_access_requests), 'they see why');
RESET ROLE; SELECT public.t_assert(NOT EXISTS (SELECT 1 FROM public.society_admins WHERE user_id = :b), 'and have no access'); SET ROLE authenticated;
SELECT public.request_society_access(NULL, 'known park', 'Ask', 'Pune', '411097', 'Bo', 'Manager', '+919897000002') AS again \gset
SELECT public.t_as(:own); SELECT public.decide_society_access(:'again', true);
RESET ROLE;
SELECT public.t_assert((SELECT count(*) = 1 FROM public.society WHERE lower(name) = 'known park') AND EXISTS (SELECT 1 FROM public.society_admins WHERE user_id = :b AND society_id = :'known'), 'a society we have is not added twice');

-- Added by email while the request waits: nothing is left to answer. A society that is off stays off.
SET ROLE authenticated;
SELECT public.t_as(:c); SELECT public.request_society_access(NULL, 'Closed Park', 'Ask', 'Pune', '411097', 'Cy', 'Manager', '+919897000003');
SELECT public.t_as(:own);
SELECT public.t_refuse(format('SELECT public.decide_society_access(%L, true)', pg_temp.req(:c)), 'switched off', 'approves for a closed society');
SELECT public.set_society_admin(:'closed', 'c@sr.test', true);
SELECT public.t_assert(public.society_access_waiting() = '[]'::jsonb, 'adding by email answers the request');
RESET ROLE;
