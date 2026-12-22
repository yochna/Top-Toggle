-- WhatsApp: dedupe, linking, isolation, confirmed actions only.
\set ON_ERROR_STOP 1
SET client_min_messages = warning;
\set cus '''50000000-0000-0000-0000-000000000001'''
\set prou '''50000000-0000-0000-0000-000000000002'''
\set adm '''10000000-0000-0000-0000-000000000001'''
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :cus, false);
SELECT public.t_expect(format('SELECT public.tt_wa_bookings(%L)', :cus), '42501', 'user calls assistant lookup');
SELECT public.t_expect('SELECT * FROM public.whatsapp_link_codes', '42501', 'user reads link codes');
SELECT public.create_whatsapp_link_code() AS code \gset
SELECT a.id AS a FROM public.addresses a LIMIT 1 \gset
SELECT id AS pnt FROM public.service_categories WHERE slug = 'ac-service' \gset
SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date + 5) AS d \gset
SELECT public.create_booking(:'a', :'pnt', NULL, 'Touch up the hallway', 'normal', :'d', '10:00', NULL, 50) AS bk \gset
RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false); SET ROLE service_role;
SELECT public.tt_wa_receive('919850000009', 'wamid.1', 'hello');
SELECT public.tt_wa_receive('919850000009', 'wamid.1', 'hello');
SELECT public.t_assert((SELECT count(*) FROM public.whatsapp_messages) = 1, 'same message stored once');
SELECT public.tt_wa_claim('919850000009') AS m \gset
SELECT public.t_assert(:'m'::jsonb->>'user_id' IS NULL, 'contact number typed in an address does not link an account');
SELECT public.t_assert(public.tt_wa_claim('919850000009') IS NULL, 'message is leased');
SELECT public.tt_wa_finish((:'m'::jsonb->>'id')::bigint);
SELECT public.t_assert(public.tt_wa_bookings(NULL) = '[]'::jsonb, 'no account, no bookings');
SELECT public.t_assert(NOT (public.tt_wa_propose('919850000009', 'cancel', :'bk'::jsonb->>'reference', 'changed my mind')->>'ok')::boolean, 'unlinked contact cannot act');
SELECT public.t_assert(NOT public.tt_wa_link('919850000009', 'WRONG000'), 'wrong code');
SELECT public.t_assert(public.tt_wa_link('919850000009', :'code'), 'right code links');
SELECT public.t_assert(NOT public.tt_wa_link('919850000009', :'code'), 'code works once');
SELECT public.t_assert(jsonb_array_length(public.tt_wa_bookings(:cus, :'bk'::jsonb->>'reference')) = 1, 'linked lookup');
SELECT public.t_assert(jsonb_array_length(public.tt_wa_bookings(:prou, :'bk'::jsonb->>'reference')) = 0, 'other account sees nothing');
SELECT public.t_assert(NOT public.tt_wa_bookings(:cus)::text ~ 'platform|MG Road|Phase 1', 'no split or address in lookups');

-- Nothing happens until the customer confirms.
SELECT public.t_assert((public.tt_wa_propose('919850000009', 'cancel', :'bk'::jsonb->>'reference', 'Changed my mind')->>'ok')::boolean, 'proposed');
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = (:'bk'::jsonb->>'id')::uuid) = 'open', 'still open');
SELECT public.t_assert((public.tt_wa_confirm('919850000009')->>'ok')::boolean, 'confirmed');
SELECT public.t_assert((SELECT status FROM public.bookings WHERE id = (:'bk'::jsonb->>'id')::uuid) = 'cancelled', 'cancelled by the backend');
SELECT public.t_assert(NOT (public.tt_wa_confirm('919850000009')->>'ok')::boolean, 'second YES does nothing');
SELECT public.t_assert(coalesce(current_setting('request.jwt.claim.sub', true), '') = '', 'identity is not left behind');

SELECT public.tt_wa_escalate('919850000009', 'asked for a person');
SELECT public.t_assert((SELECT human_since IS NOT NULL FROM public.whatsapp_contacts WHERE wa_id = '919850000009'), 'escalated');
RESET ROLE;
SELECT public.t_assert(EXISTS (SELECT 1 FROM public.notifications WHERE event = 'whatsapp.escalated' AND user_id = :adm), 'staff alerted');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :prou, false);
SELECT public.t_assert((SELECT count(*) FROM public.whatsapp_messages) = 0, 'pro reads chats');
SELECT public.t_expect('SELECT public.set_whatsapp_handoff(''919850000009'', false)', '42501', 'pro hands back chat');
SELECT set_config('request.jwt.claim.sub', :adm, false);
SELECT public.set_whatsapp_handoff('919850000009', false);
RESET ROLE;
\echo '  whatsapp: ok'
