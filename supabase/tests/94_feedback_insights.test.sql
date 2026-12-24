-- Feedback, profile photos, the WhatsApp thank-you, insights.
-- Follows on from 92_booking_flow and 70_whatsapp.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set adm '''10000000-0000-0000-0000-000000000001'''
\set cus '''92000000-0000-0000-0000-000000000003'''
\set cu2 '''92000000-0000-0000-0000-000000000004'''
\set sa1 '''92000000-0000-0000-0000-000000000001'''

SET ROLE authenticated; SELECT public.t_as(:cus);
SELECT public.t_expect($q$SELECT public.tt_submit_feedback(NULL, 'problem', 'The page is broken', NULL, NULL, NULL, NULL)$q$, '42501', 'browser writes feedback directly');
SELECT public.t_expect($q$INSERT INTO public.site_feedback(reference, kind, message) VALUES ('X', 'problem', 'The page is broken')$q$, '42501', 'browser inserts feedback');
RESET ROLE; SET ROLE service_role;
SELECT public.tt_submit_feedback(:cus, 'problem', 'The page is broken on my phone', 'Flo', 'flo@example.com', '/', NULL) AS r1 \gset
SELECT public.t_assert(public.tt_submit_feedback(:cus, 'problem', 'The page is broken on my phone', 'Flo', 'flo@example.com', '/', NULL) = :'r1', 'double tap keeps one');
SELECT public.tt_submit_feedback(NULL, 'support', 'Do you work in my area?', NULL, '+919800000000', '/', NULL) AS r2 \gset
RESET ROLE; SET ROLE authenticated;
SELECT public.t_as(:cus);
SELECT public.t_assert((SELECT count(*) FROM public.site_feedback) = 0 AND jsonb_array_length(public.my_feedback()) = 1, 'sender sees their own, through the function');
SELECT public.t_as(:sa1); SELECT public.t_assert((SELECT count(*) FROM public.site_feedback) = 0, 'society admin reads feedback');
SELECT public.t_expect($q$SELECT public.update_feedback(gen_random_uuid(), 'resolved', NULL, 'Done and dusted')$q$, '42501', 'society admin resolves feedback');
SELECT public.t_as(:adm);
SELECT id AS f1 FROM public.site_feedback WHERE reference = :'r1' \gset
SELECT public.t_refuse(format('SELECT public.update_feedback(%L, ''resolved'', NULL, NULL)', :'f1'), 'what was done', 'resolved without saying how');
SELECT public.update_feedback(:'f1', 'in_progress', 'Private: known bug', NULL);
SELECT public.update_feedback(:'f1', 'resolved', 'Private: known bug', 'Fixed the menu on small phones');
SELECT public.t_as(:cus);
SELECT public.t_assert(public.my_feedback()->0->>'status' = 'resolved' AND public.my_feedback()::text !~ 'Private', 'sender sees the result, not our notes');
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.notifications WHERE event = 'feedback.resolved'), 'sender is told');

-- Profile photo: own folder, private, optional.
SELECT public.t_refuse(format('SELECT public.set_avatar(%L)', :cus || '/me.jpg'), 'did not upload', 'photo that is not there');
INSERT INTO storage.objects(bucket_id, name, owner_id) VALUES ('avatars', :cus || '/me.jpg', :cus);
SELECT public.t_expect(format('INSERT INTO storage.objects(bucket_id, name, owner_id) VALUES (''avatars'', %L, %L)', :cu2 || '/me.jpg', :cus), '42501', 'photo in someone else''s folder');
SELECT public.set_avatar(:cus || '/me.jpg');
SELECT public.t_assert(public.my_context()::text ~ 'me.jpg', 'photo is on the profile');
SELECT public.t_as(:cu2);
SELECT public.t_assert((SELECT count(*) FROM storage.objects WHERE bucket_id = 'avatars') = 0, 'stranger sees the photo');
SELECT public.t_refuse(format('SELECT public.set_avatar(%L)', :cus || '/me.jpg'), 'did not upload', 'uses someone else''s photo');
SELECT public.t_as(:cus); SELECT public.set_avatar(NULL);
SELECT public.t_assert(public.my_context()::text !~ 'me.jpg', 'photo removed');
RESET ROLE;

-- Thank-you: the finished job in 92 had no WhatsApp connected.
SELECT public.t_assert((SELECT m.status FROM public.service_messages m JOIN public.bookings b ON b.id = m.booking_id WHERE b.customer_id = :cus) = 'skipped', 'nothing is sent without consent');
SELECT b.id AS done FROM public.bookings b WHERE b.customer_id = :cus AND b.status = 'closed' \gset
DELETE FROM public.service_messages WHERE booking_id = :'done';
INSERT INTO public.whatsapp_contacts(wa_id, user_id, linked_at) VALUES ('919892000011', :cus, now());
UPDATE public.bookings SET status = 'work_completed' WHERE id = :'done'; UPDATE public.bookings SET status = 'closed' WHERE id = :'done';
SELECT public.t_assert((SELECT status FROM public.service_messages WHERE booking_id = :'done') = 'queued', 'queued once connected');
SET ROLE service_role;
SELECT public.t_assert((SELECT wa_id FROM public.tt_claim_thanks()) = '919892000011', 'claimed');
SELECT public.t_assert((SELECT count(*) FROM public.tt_claim_thanks()) = 0, 'not claimed twice');
SELECT public.tt_finish_thanks(:'done', 'failed', NULL, '503 busy', true);
SELECT public.t_assert((SELECT status FROM public.service_messages WHERE booking_id = :'done') = 'queued', 'a refused message is tried again');
UPDATE public.service_messages SET next_attempt_at = now() WHERE booking_id = :'done';
SELECT count(*) FROM public.tt_claim_thanks();
SELECT public.tt_finish_thanks(:'done', 'sent', 'wamid.thanks', NULL, false);
SELECT public.tt_wa_status('wamid.thanks', 'delivered', NULL);
SELECT public.t_assert((SELECT status FROM public.service_messages WHERE booking_id = :'done') = 'delivered', 'delivery comes from WhatsApp itself');
RESET ROLE;
UPDATE public.bookings SET status = 'work_completed' WHERE id = :'done'; UPDATE public.bookings SET status = 'closed' WHERE id = :'done';
SELECT public.t_assert((SELECT status FROM public.service_messages WHERE booking_id = :'done') = 'delivered', 'one thank-you per job, ever');

-- Insights
SET ROLE authenticated; SELECT public.t_as(:cus);
SELECT public.t_expect('SELECT public.admin_insights(current_date - 6, current_date)', '42501', 'customer reads insights');
SELECT public.t_as(:adm);
SELECT public.admin_insights((now() AT TIME ZONE 'Asia/Kolkata')::date - 6, (now() AT TIME ZONE 'Asia/Kolkata')::date) AS ins \gset
SELECT public.t_assert((:'ins'::jsonb->>'bookings')::int > 5 AND (SELECT sum((x->>'n')::int) FROM jsonb_array_elements(:'ins'::jsonb->'per_day') x) = (:'ins'::jsonb->>'bookings')::int, 'daily counts add up');
SELECT public.t_assert(:'ins' !~* 'Flo |9892|B-12|@', 'no personal details in the numbers');
RESET ROLE;
\echo '  feedback, photos, thank-you, insights: ok'
