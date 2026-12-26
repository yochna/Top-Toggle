-- A link from a society admin fills in the form. It never approves anybody.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set sad '''98000000-0000-0000-0000-000000000001'''
\set oth '''98000000-0000-0000-0000-000000000002'''
\set pro '''98000000-0000-0000-0000-000000000003'''
\set thief '''98000000-0000-0000-0000-000000000004'''
INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x.id::uuid, x.mail, now() FROM (VALUES (:sad, 'sad@il.test'), (:oth, 'oth@il.test'), (:pro, 'pro@il.test'), (:thief, 'thief@il.test')) x(id, mail);
INSERT INTO public.society(name, area, city, pincode, is_active) VALUES ('Link One', 'Link', 'Pune', '411098', true) RETURNING id AS s1 \gset
INSERT INTO public.society(name, area, city, pincode, is_active) VALUES ('Link Two', 'Link', 'Pune', '411098', true) RETURNING id AS s2 \gset
INSERT INTO public.society_admins(user_id, society_id) VALUES (:sad, :'s1'), (:oth, :'s2');
SELECT id AS cat FROM public.service_categories WHERE slug = 'plumber' \gset
CREATE FUNCTION pg_temp.make_pro(p_user uuid, p_phone text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE v uuid; BEGIN
  INSERT INTO public.pros(user_id, full_name, phone, base_pincode, status) VALUES (p_user, 'Link Pro', p_phone, '411098', 'pending') RETURNING id INTO v;
  INSERT INTO public.pro_documents(pro_id, kind, storage_path, mime_type, size_bytes) VALUES (v, 'id_proof', v || '/id.jpg', 'image/jpeg', 1); RETURN v; END $$;
CREATE FUNCTION pg_temp.cleared(p uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT public.tt_pro_cleared(p, NULL) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

SET ROLE authenticated;
SELECT public.t_as(:oth);
SELECT public.t_expect(format('SELECT public.society_add_pro(%L, ''Ramu'', ''+919898000001'', NULL, NULL, ARRAY[%L]::uuid[])', :'s1', :'cat'), '42501', 'another society adds a Pro here');
SELECT public.t_as(:sad);
SELECT public.t_refuse(format('SELECT public.society_add_pro(%L, ''Ramu'', ''+919898000001'', NULL, NULL, ''{}'')', :'s1'), 'what work', 'no trade');
SELECT public.t_refuse(format('SELECT public.society_add_pro(%L, ''Ramu'', ''+919898000001'', NULL, NULL, ARRAY[%L]::uuid[])', :'s1', :'s1'), 'what work', 'a trade we do not have');
SELECT public.society_add_pro(:'s1', 'Ramu', '+919898000001', NULL, NULL, ARRAY[:'cat']::uuid[]) AS tok \gset
SELECT public.t_assert(public.society_overview(:'s1')->'invites'->0->>'token' = :'tok', 'the admin can send the link again');
SELECT public.t_expect('SELECT count(*) FROM public.society_invites', '42501', 'nobody reads the links directly');

SELECT public.t_as(:pro);
SELECT public.t_assert(public.open_society_invite(gen_random_uuid()) IS NULL, 'a made-up link shows nothing');
SELECT public.t_assert((SELECT j->>'phone' = '+919898000001' AND j->>'society' = 'Link One' AND j->'skills'->>0 = :'cat' FROM public.open_society_invite(:'tok') j), 'the link fills in the form');
-- Another number than the admin typed: the link still finds its way back.
SELECT pg_temp.make_pro(:pro, '+919898000009') AS p \gset
SELECT public.t_assert(public.my_societies()->'invites' = '[]'::jsonb, 'not theirs before they open it as a Pro');
SELECT public.open_society_invite(:'tok');
SELECT public.t_assert(jsonb_array_length(public.my_societies()->'invites') = 1, 'then it is');
SELECT public.t_as(:thief);
SELECT pg_temp.make_pro(:thief, '+919898000008');
SELECT public.t_assert(public.open_society_invite(:'tok') IS NULL, 'and nobody else can use it');
SELECT public.t_as(:pro);
SELECT public.apply_to_society(:'s1') AS m \gset
SELECT public.t_assert(NOT pg_temp.cleared(:'p'), 'being added and accepting is not being approved');
SELECT public.t_assert(public.open_society_invite(:'tok') IS NULL, 'a used link is finished');
SELECT public.t_as(:sad);
SELECT public.t_refuse(format('SELECT public.society_decide(%L, ''approve'')', :'m'), 'photo ID', 'the admin approves without opening the ID');
SELECT public.t_assert(public.society_overview(:'s1')->'invites' = '[]'::jsonb AND (public.society_overview(:'s1')->'pros'->0->>'added_by_admin')::boolean, 'the admin sees them waiting for checks');

SELECT public.society_add_pro(:'s1', 'Old', '+919898000002', NULL, NULL, ARRAY[:'cat']::uuid[]) AS old \gset
RESET ROLE;
UPDATE public.society_invites SET created_at = now() - interval '31 days' WHERE token = :'old';
SET ROLE authenticated;
SELECT public.t_as(:thief); SELECT public.t_assert(public.open_society_invite(:'old') IS NULL, 'a link works for 30 days');
RESET ROLE;
