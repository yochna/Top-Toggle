-- A society admin adds a Pro with the complete verification (20261231001800).
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set sad '''99100000-0000-0000-0000-000000000001'''
\set oth '''99100000-0000-0000-0000-000000000002'''
\set ramu '''99100000-0000-0000-0000-000000000003'''
\set thief '''99100000-0000-0000-0000-000000000004'''
\set diff '''99100000-0000-0000-0000-000000000005'''
INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x.id::uuid, x.mail, now() FROM (VALUES (:sad, 'sad@sp.test'), (:oth, 'oth@sp.test'), (:ramu, 'ramu@sp.test'), (:thief, 'thief@sp.test'), (:diff, 'diff@sp.test')) x(id, mail);
INSERT INTO public.society(name, area, city, pincode, is_active) VALUES ('Full One', 'Full', 'Pune', '411099', true) RETURNING id AS s1 \gset
INSERT INTO public.society(name, area, city, pincode, is_active) VALUES ('Full Two', 'Full', 'Pune', '411099', true) RETURNING id AS s2 \gset
INSERT INTO public.society_admins(user_id, society_id) VALUES (:sad, :'s1'), (:oth, :'s2');
SELECT id AS cat FROM public.service_categories WHERE slug = 'plumber' \gset
SELECT jsonb_object_agg(key, 'Checked in person') AS checks FROM public.verification_items WHERE is_active AND is_required \gset
CREATE FUNCTION pg_temp.file(p_society uuid, p_owner uuid, p_n text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN
  INSERT INTO storage.objects(bucket_id, name, owner, metadata) VALUES ('pro-documents', p_society || '/' || p_n || '.jpg', p_owner, '{"mimetype": "image/jpeg", "size": 100}'); RETURN p_society || '/' || p_n || '.jpg'; END $$;
CREATE FUNCTION pg_temp.make_pro(p_user uuid, p_name text, p_phone text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$ DECLARE v uuid; BEGIN
  INSERT INTO public.pros(user_id, full_name, phone, base_pincode, status) VALUES (p_user, p_name, p_phone, '411099', 'pending') RETURNING id INTO v; RETURN v; END $$;
CREATE FUNCTION pg_temp.cleared(p uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT public.tt_pro_cleared(p, NULL) $$;
CREATE FUNCTION pg_temp.add(p_society uuid, p_phone text, p_docs jsonb, p_checks jsonb, p_cat uuid, p_agreed boolean DEFAULT true) RETURNS uuid LANGUAGE sql AS $$
  SELECT public.society_add_verified_pro(p_society, 'Ramu  Kale', p_phone, NULL, ARRAY[p_cat], 8, 'Kothrud', '411099', p_docs, p_checks, p_agreed) $$;
CREATE FUNCTION pg_temp.doc(p text) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_array(jsonb_build_object('kind', 'id_proof', 'path', p)) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;
SELECT pg_temp.file(:'s1', :sad, '1') AS f1 \gset
SELECT pg_temp.file(:'s1', :sad, '2') AS f2 \gset
SELECT pg_temp.file(:'s1', :sad, '3') AS f3 \gset
SELECT pg_temp.file(:'s2', :oth, '4') AS f4 \gset
SELECT pg_temp.file(:'s1', :sad, '5') AS f5 \gset

SET ROLE authenticated;
-- Only for their own society, and only when complete.
SELECT public.t_as(:oth);
SELECT public.t_expect(format('SELECT pg_temp.add(%L, ''+919899000001'', pg_temp.doc(%L), %L, %L)', :'s1', :'f1', :'checks', :'cat'), '42501', 'another society adds a Pro here');
SELECT public.t_expect(format('INSERT INTO storage.objects(bucket_id, name, owner) VALUES (''pro-documents'', %L, auth.uid())', :'s1' || '/x.jpg'), '42501', 'or uploads into its folder');
SELECT public.t_as(:sad);
INSERT INTO storage.objects(bucket_id, name, owner) VALUES ('pro-documents', :'s1' || '/own.jpg', auth.uid());
SELECT public.t_refuse(format('SELECT pg_temp.add(%L, ''+919899000001'', ''[]'', %L, %L)', :'s1', :'checks', :'cat'), 'photo ID', 'no photo ID');
SELECT public.t_refuse(format('SELECT pg_temp.add(%L, ''+919899000001'', pg_temp.doc(%L), %L::jsonb - ''reference'', %L)', :'s1', :'f1', :'checks', :'cat'), 'Still to check: Reference', 'a check left out');
SELECT public.t_refuse(format('SELECT pg_temp.add(%L, ''+919899000001'', pg_temp.doc(%L), %L::jsonb || ''{"phone": " "}'', %L)', :'s1', :'f1', :'checks', :'cat'), 'Phone number', 'a check with nothing written');
SELECT public.t_refuse(format('SELECT pg_temp.add(%L, ''+919899000001'', pg_temp.doc(%L), %L, %L, false)', :'s1', :'f1', :'checks', :'cat'), 'agreed', 'the Pro was not asked');
SELECT public.t_refuse(format('SELECT pg_temp.add(%L, ''+919899000001'', pg_temp.doc(%L), %L, %L)', :'s1', :'f4', :'checks', :'cat'), 'Upload not found', 'a file from another society');
SELECT pg_temp.add(:'s1', '+919899000001', pg_temp.doc(:'f1'), :'checks', :'cat') AS tok \gset
SELECT public.t_refuse(format('SELECT pg_temp.add(%L, ''+919899000002'', pg_temp.doc(%L), %L, %L)', :'s1', :'f1', :'checks', :'cat'), 'Upload not found', 'one ID for two people');
SELECT public.t_assert((public.society_overview(:'s1')->'invites'->0->>'verified')::boolean, 'the list shows it is complete');
SELECT public.t_expect('SELECT 1 FROM public.society_invite_documents', '42501', 'nobody reads the files list directly');

-- The right person: same name (spaces and case aside) and phone, through the link.
SELECT public.t_as(:ramu);
SELECT public.t_assert((SELECT (j->>'verified')::boolean AND j->>'experience_years' = '8' AND j->>'base_area' = 'Kothrud' AND NOT j ? 'checks' FROM public.open_society_invite(:'tok') j), 'the form is filled in, without the admin''s notes');
SELECT pg_temp.make_pro(:ramu, 'ramu kale', '+919899000001') AS p1 \gset
SELECT public.open_society_invite(:'tok');
SELECT public.t_assert((SELECT count(*) = 1 AND bool_and(state = 'pending') FROM public.pro_documents), 'their ID is there, not yet accepted');
SELECT public.t_assert((SELECT count(*) FROM storage.objects WHERE name = :'f1') = 0, 'but the file itself stays with those who check');
SELECT public.apply_to_society(:'s1') AS m1 \gset
SELECT public.t_assert(NOT pg_temp.cleared(:'p1'), 'joining is not being approved');
SELECT public.t_as(:oth);
SELECT public.t_assert((SELECT count(*) FROM storage.objects WHERE name = :'f1') = 0, 'another society can''t open it');
SELECT public.t_as(:sad);
SELECT public.t_assert((SELECT count(*) FROM storage.objects WHERE name = :'f1') = 1, 'this one can');
SELECT public.t_assert((SELECT bool_and(c->>'state' = 'verified' AND c->>'note' = 'Checked in person') FROM jsonb_array_elements(public.society_pro_detail(:'m1')->'checks') c WHERE (c->>'required')::boolean), 'the checks came along with their notes');
-- Changing name or number before the decision undoes who-is-it checks.
RESET ROLE; UPDATE public.pros SET phone = '+919899000077' WHERE id = :'p1'; SET ROLE authenticated; SELECT public.t_as(:sad);
SELECT public.t_refuse(format('SELECT public.society_decide(%L, ''approve'')', :'m1'), 'Still to check: Identity document, Photo and identity match, Phone number', 'approve after the number changed');
SELECT public.society_set_check(:'m1', k, 'verified', 'Again') FROM unnest(ARRAY['identity_document', 'photo_match', 'phone']) k;
SELECT public.society_decide(:'m1', 'approve');
SELECT public.t_assert(pg_temp.cleared(:'p1'), 'the admin''s approval clears them');

-- Somebody who only knows the name and number gets nothing.
SELECT pg_temp.add(:'s1', '+919899000003', pg_temp.doc(:'f2'), :'checks', :'cat') AS tok2 \gset
SELECT public.t_as(:thief);
SELECT pg_temp.make_pro(:thief, 'Ramu Kale', '+919899000003') AS p2 \gset
SELECT public.t_refuse(format('SELECT public.apply_to_society(%L)', :'s1'), 'photo ID', 'a stranger with the number uses the admin''s ID');
-- Opened the link, but is somebody else: normal checks.
SELECT public.t_as(:sad); SELECT pg_temp.add(:'s1', '+919899000004', pg_temp.doc(:'f3'), :'checks', :'cat') AS tok3 \gset
SELECT public.t_as(:diff);
SELECT pg_temp.make_pro(:diff, 'Somebody Else', '+919899000004') AS p3 \gset
SELECT public.open_society_invite(:'tok3');
SELECT public.t_assert((SELECT count(*) FROM public.pro_documents) = 0, 'another name: the ID is not theirs');
RESET ROLE; INSERT INTO public.pro_documents(pro_id, kind, storage_path, mime_type, size_bytes) VALUES (:'p3', 'id_proof', 'sp/own', 'image/jpeg', 1); SET ROLE authenticated;
SELECT public.t_as(:diff); SELECT public.apply_to_society(:'s1') AS m3 \gset
SELECT public.t_as(:sad);
SELECT public.t_assert((SELECT bool_and(c->>'state' = 'pending') FROM jsonb_array_elements(public.society_pro_detail(:'m3')->'checks') c), 'and every check starts empty');

-- Files nobody needs are found; files in use are not.
SELECT public.t_expect('SELECT public.society_unused_files()', '42501', 'a user lists unused files');
SELECT pg_temp.add(:'s1', '+919899000005', pg_temp.doc(:'f5'), :'checks', :'cat') AS tok5 \gset
RESET ROLE;
SELECT public.t_assert((SELECT array_agg(f ORDER BY f) FROM public.society_unused_files() f) = ARRAY[:'f3'], 'only the one that was not used');
UPDATE public.society_invites SET state = 'cancelled' WHERE token = :'tok5';
UPDATE storage.objects SET created_at = now() - interval '2 days' WHERE name IN (:'s1' || '/own.jpg', :'f1');
SELECT public.t_assert((SELECT count(*) = 3 AND NOT bool_or(f IN (:'f1', :'f2')) FROM public.society_unused_files() f), 'then a removed one and a form never sent');
SELECT set_config('request.jwt.claim.sub', '', false);
