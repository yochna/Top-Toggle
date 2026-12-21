# Development progress

| Phase | Scope | Status | Verified by |
|---|---|---|---|
| 1 | Auth (email + phone OTP), multi-tenant schema, RLS, RBAC, platform console | Done | `test:db` 10, `test:e2e:phase1` |
| 2 | Society setup: structure, residents, technicians, vendors, services, pricing, imports | Done | `test:db` 20, `test:e2e:phase2` |
| 3 | Booking wizard, admin booking console, assignment, technician app, in-app notifications | Done | `test:db` 30, `test:e2e:phase3` |
| 4 | Estimates, manual payments, receipts, refunds, reviews, complaints, free revisits | Done | `test:db` 40, `test:e2e:phase4` |
| 5 | Email queue + worker, email opt-out, reports with charts and CSV export, audit log viewer, integrations status | Done (email sending pending keys) | `test:db` 50, `npm test`, `test:e2e:phase5` |
| 6 | PWA/offline, security review, full documentation | Not started | — |

## Pending integrations

| Integration | State | What works without it | To enable |
|---|---|---|---|
| Email (Resend) | Code complete, **pending keys** | Emails are queued per notification and marked `pending_integration` by the worker; never reported as sent. In-app notifications work. | Set `RESEND_API_KEY`, `NOTIFICATIONS_FROM_EMAIL` (verified domain) and `CRON_SECRET`; schedule `GET /api/cron/notifications` (vercel.json: every 5 min, needs Vercel Pro; on Hobby use an external scheduler or Supabase pg_cron + pg_net). |
| Phone OTP (SMS) | Pending provider | Email sign-in | Configure an SMS provider in Supabase → Authentication → Phone. |
| Online payments (Razorpay) | Not built | Manual payments with numbered receipts | Future phase; `gateway` method is refused by `record_payment`. |
| WhatsApp (official Business API) | Not built | In-app + email | Future phase; official API only. |
