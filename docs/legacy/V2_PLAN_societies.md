# Tap & Toggle v2 — Architecture & Implementation Plan

Status: **Proposed — awaiting approval** · 2026-12-21

## 1. What exists today (v1)

| Area | v1 state | Fit with v2 spec |
|---|---|---|
| Model | Single-operator managed dispatch (NIBM, Pune). Tap & Toggle is merchant of record. | Different: v2 is multi-tenant SaaS, each society runs its own ops. |
| Auth | No real user accounts. Admin = shared password + HMAC cookie; pros = phone + PIN; residents = phone-anchored magic tracking links. | Incompatible. v2 needs Supabase Auth + per-user roles. |
| Schema | 14 tables (`society`, `customer`, `job`, `pro`, `payment`, `job_offer`, …). `customer.phone` globally unique; no `society_id` on most rows; RLS = "anon insert, service-role everything". | Not tenant-scoped; RLS does no real authorisation. Cannot be evolved cleanly. |
| UI | Marketing landing page, booking form, `/track/[id]`, `/admin`, `/pro`. Teal + amber. | Landing reusable after re-skin; portals need rebuild. |
| Libraries | Next 14, Tailwind 3, supabase-js, lucide. No shadcn, RHF, Zod, React Query, Recharts. | Add per spec. |
| Governance | `Rules.md` / `BLUEPRINT.md` lock scope to P0/P1, teal+amber, WhatsApp-first. | Directly contradicted by the v2 prompt. |

**Recommendation:** treat v2 as a new application in the same repo.
- New migration set under `supabase/migrations/` (v1 migrations moved to `supabase/legacy/`, not applied to the new project).
- New Supabase project (v1 data stays untouched in the old one; optional one-off import script later).
- Keep and re-skin: landing page sections, rate-limit helper pattern, photo-validation logic, invoice print layout.
- Retire: HMAC admin cookie, pro PIN auth, phone-link tracking, rating-dispatch offers, platform-fee split.
- Update `Rules.md` and `BLUEPRINT.md` Decision Log to record the pivot.

## 2. Target architecture

```
Browser / PWA (Next.js App Router, RSC + client islands)
   │  Supabase Auth session (cookies via @supabase/ssr)
   ▼
Next.js server (Vercel)
   ├─ Server Components: read through user-scoped Supabase client → RLS applies
   ├─ Server Actions: Zod-validate → permission check (has_permission RPC) → write via user client
   ├─ Route handlers: receipts (PDF/print), CSV export, webhooks (Razorpay, later)
   └─ Service-role client: ONLY for platform onboarding, notification fan-out, imports (server-only module)
   ▼
Supabase
   ├─ Postgres: tenant tables (all carry society_id), RLS on every table
   ├─ SQL functions (SECURITY DEFINER, search_path pinned):
   │    is_platform_admin(), is_society_member(sid), has_permission(sid, perm),
   │    is_assigned_technician(booking_id), state-transition RPCs
   ├─ Triggers: updated_at, booking reference generator, status history, audit log, notification enqueue
   ├─ Storage: private buckets `booking-media`, `estimate-media`; signed URLs only
   └─ Edge Function / Vercel cron: email notification dispatcher (Resend) — pending key
```

### Tenancy & RBAC
- `society_members(user_id, society_id, status)` — one row per user per society.
- `roles` (system: `society_admin`, `helpdesk`, `technician`, `resident`; societies may clone/customise) → `role_permissions` → `permissions` (e.g. `bookings.view_all`, `bookings.assign`, `residents.manage`, `pricing.manage`).
- `user_roles(member_id, role_id)`. Platform super admin lives in `platform_admins`, separate from society roles.
- RLS policies call `has_permission(society_id, 'x')` — no role strings in policies or UI. UI uses a typed `can(perm)` from the same data.
- Active society stored in a cookie; user with >1 membership gets a society switcher.

### Booking state machine
One `booking_status` enum (submitted → received → assigned → confirmed → on_the_way → arrived → in_progress → estimate_submitted → awaiting_approval → work_completed → awaiting_confirmation → closed, plus cancelled / rejected / reopened). Allowed transitions + required permission encoded in a SQL table `booking_transitions`; a single `transition_booking(booking_id, to_status, note)` RPC enforces it, writes `booking_status_history`, audit log, and enqueues notifications. Clients never `UPDATE bookings.status` directly.

### Double-booking guard
`booking_assignments` with an exclusion constraint on `(technician_id, tstzrange(slot_start, slot_end))` where active; slot capacity checked inside the assignment RPC.

## 3. Schema (v2, ~45 tables)
As listed in spec §16. All tenant tables: `id uuid pk`, `society_id uuid not null`, `created_at/updated_at/created_by/updated_by`, `deleted_at` where history matters. Money as `numeric(12,2)` with `CHECK (amount_paid <= amount_payable)` etc. Booking reference: `TT-<SOCIETYCODE>-<YYMM>-<seq>` via per-society sequence table.

## 4. Route map
As spec §6: `/app/*` (resident), `/admin/*` (society), `/technician/*`, `/platform/*`, plus `/login`, `/auth/callback`, `/select-society`, `/offline`. Middleware refreshes the Supabase session and gates by auth; role gating happens server-side in each layout (`requirePermission`).

## 5. Phases (each ends deployable, with tests)

| Phase | Deliverable | Verification |
|---|---|---|
| 1 Foundation | Deps (shadcn/ui, RHF, Zod, @supabase/ssr, React Query, date-fns, Recharts, TanStack Table), green design system, schema + RLS migrations, auth (login, magic link, reset), role redirect, society switcher, platform: create society + invite first admin | Migrations applied to local Postgres; **pgTAP / SQL RLS tests** (cross-tenant denial); `next build` green |
| 2 Society admin | Settings, towers/floors/apartments, residents + CSV/XLSX import, technicians/vendors, catalogue, pricing | Server-action tests + RLS tests |
| 3 Resident app | Home, services, booking wizard w/ photo upload, slots, My Requests, detail timeline, cancel/reschedule | Playwright happy-path |
| 4 Technician app | Jobs, accept/reject, status flow, estimates, before/after photos, availability | Playwright + RLS |
| 5 Operations | Assignment suggestions, scheduling config, complaints, payments + receipts, notifications (in-app + email), reports + CSV | End-to-end §26 scenario script |
| 6 Production | PWA (manifest, SW, offline page), audit log viewer, security review, perf, docs | Lighthouse PWA, security checklist |

## 6. Missing configuration (needed from you)

| Item | Needed for | Without it |
|---|---|---|
| New Supabase project URL + anon key + service-role key | Running against real DB, Vercel deploy | I build and test against a local Postgres/Supabase in this container; you apply migrations yourself |
| Email provider (recommend Resend) API key + verified sender domain | Email notifications, invites | In-app notifications work; email rows logged as `pending_integration` |
| Supabase Auth SMTP (can reuse Resend) | Magic links / password reset beyond Supabase's dev rate limit | Supabase default mailer (≈2-4 emails/hour) |
| Phone OTP (Twilio / MSG91) | SMS login | Email login only |
| Razorpay keys | Online payments | Manual payment recording only (spec allows) |
| WhatsApp Business Platform (Meta) | WhatsApp notifications | Channel stubbed, marked pending |
| VAPID keys | Browser push | Generated by me; documented |
| First platform admin email | Bootstrap | Seed script takes it as an argument |

## 7. Decisions needed before Phase 1
1. Replace v1 (recommended) vs. keep v1 running alongside.
2. Resident login method for launch.
3. Fresh Supabase project vs. reuse current one.
4. OK to rewrite `Rules.md` / `BLUEPRINT.md` to the v2 spec.
