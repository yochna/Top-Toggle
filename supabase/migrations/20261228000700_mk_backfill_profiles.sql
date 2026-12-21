-- Accounts created before the marketplace migrations have no profile row (the
-- sign-up trigger only fires for new users). Create one for each, the same way
-- the trigger would. Safe to re-run.
INSERT INTO public.profiles(id, email, phone, full_name)
SELECT u.id, u.email,
       CASE WHEN u.phone IS NOT NULL AND u.phone <> '' THEN '+' || ltrim(u.phone, '+') END,
       nullif(trim(coalesce(u.raw_user_meta_data->>'full_name', '')), '')
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
ON CONFLICT (id) DO NOTHING;
