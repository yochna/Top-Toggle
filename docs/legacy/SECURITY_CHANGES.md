# Security hardening — rollout checklist (Dec 2026)

Do these **in order**.

1. **Set env vars on Vercel** (Production + Preview), then redeploy:
   - `SUPABASE_SERVICE_ROLE_KEY` — now REQUIRED (the anon-key fallback was removed).
   - `ADMIN_EMAILS` — comma-separated operator emails. Without it, Supabase-Auth admin login is refused.
   - `ADMIN_SESSION_SECRET` — long random value (also used for technician OTP + customer cookies).
   - `TWILIO_*` — needed so technicians can receive PIN-reset codes in production.
   - Make sure `ALLOW_DEMO_LOGIN` is **not** set (it is ignored in production now, but remove it anyway).
2. **Run the migration** `supabase/migrations/20261219000000_security_hardening.sql` in the Supabase SQL editor.
3. **Supabase dashboard → Authentication → Providers → Email:** turn OFF "Allow new users to sign up".
   Delete any Auth users that are not operators.
4. **Rotate secrets** (the old PIN-reset hole could have been used already):
   - Change `PRO_SESSION_SECRET` / `ADMIN_SESSION_SECRET` → signs everyone out, including any hijacked session.
     (Note: this also changes every job's completion PIN, since it is derived from the secret.)
   - Rotate the Supabase **anon** key only if you want to be thorough; the migration already removes its access.
5. **Review technicians** in Admin → Pros. Any pro that self-registered before this change was auto-approved;
   check ID/vetting for each and deactivate anyone unknown.
6. **Check Razorpay** (if enabled): look for duplicate rows in `payment` with the same `razorpay_payment_id`
   (the migration's unique index will fail if duplicates exist — delete the extra rows first).
7. **Consider data exposure:** until this migration, customer names/phones/addresses were readable with the public
   anon key. Under the DPDP Act 2023 you may have notification duties — worth a conversation with a lawyer.
