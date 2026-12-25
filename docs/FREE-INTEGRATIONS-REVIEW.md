# Free integrations review

Checked 25 December 2026, from the code and from provider pages found by web search. Audit and plan only: **no provider was switched.**

**Proof marks**
- **V** = stated on the provider's own page, as shown in search results. We could not open the pages directly, so check the live page before paying.
- **T** = third-party site only, or sources disagree.
- **A** = our own estimate.

Prices are before Indian tax unless noted. For totals we assume $1 = ₹90 (A).

## Short answer

- The app runs today with no paid outside service except hosting and the database. Everything else is optional or has a built-in fallback.
- **Three things can't stay free for a real business:**
  1. **Vercel Hobby** is for personal, non-commercial use only (V). A business needs Pro, $20 a month.
  2. **Supabase Free** pauses after a week of low activity and has no automatic backups (V). Not safe for live bookings. Pro is $25 a month.
  3. **A domain**, needed to send email. Price depends on the seller.
- So the realistic floor is **about $45 (₹4,050) a month plus a domain**, before payment fees.

## 1. Inventory

"Configured" is what we could see from outside the live site. It is not proof that the service works end to end.

| Service | Used for | In the code? | Live state | Core? |
|---|---|---|---|---|
| Supabase Postgres | All data, rules, job selection | Real | Live | Core |
| Supabase Auth | Password, email link and phone sign-in | Real | Password works. Email confirmation was off when last checked. No SMS provider | Core |
| Supabase Storage | Job photos, IDs, payment screenshots, Pro photos | Real | Live | Core |
| Supabase Realtime | Not used. Pages refresh on a timer and ask for new alerts | Not integrated | None | No |
| Supabase Edge Functions | Not used. Next.js server code does this work | Not integrated | None | No |
| pg_cron | Checks for late jobs and payments every 5 minutes | Real | Set up by the migrations | Core |
| Vercel hosting | The website | Real | Live | Core |
| Vercel Cron | Once-a-day backup run for alerts | Real | Secret is set | Optional backup |
| Direct UPI | Visit charge: link or QR, then staff find the money in the bank | Real, no provider | The UPI ID was a test one when last checked | Core |
| Razorpay | Online payment, refund, signed webhook | Real | Not configured | Optional |
| Resend | Job emails | Real | Key not confirmed | Optional |
| SMTP for sign-in emails | Confirm email, reset password | Supabase setting, no code | Built-in test sender | **Core before opening to the public** |
| In-app alerts | Every booking step | Real | Live | Core |
| Web Push | Alerts with the site closed. Our own keys, no provider account | Real | Built in; not tested by us on a real phone | Optional |
| Firebase Cloud Messaging | Not used directly. Chrome delivers web push through Google by itself | Not integrated | None | No |
| WhatsApp link (`wa.me`) | Customer opens a chat with our number | Real | Optional setting | Optional |
| WhatsApp Business API | Assistant, and one thank-you message | Real | Not configured | Optional |
| Gemini | Website help chat, admin summary | Real | Not confirmed; built-in answers otherwise | Optional |
| Anthropic | WhatsApp replies; also website chat if set | Real | Not confirmed | Optional |
| Leaflet with map tiles | Pin an address, see the Pro on a map | Real | No tile address set, so maps are hidden | Optional |
| Google Maps link | Pro opens directions. A plain link, no key | Real | Works | Optional |
| Address search, routes, arrival time | None | Not integrated | None | No |
| Web Speech | Speak instead of typing | Real, in the browser | Works where the browser supports it | Optional |
| SMS | Phone sign-in page exists | Page only, **no provider** | Says "isn't switched on yet" | Optional |
| Error monitoring, analytics, CAPTCHA | None | Not integrated | None | See section 9 |

## 2. Missing, stand-in or not set up for production

- **Tested only against stand-ins, never with real accounts:** Razorpay, WhatsApp API, Gemini, Anthropic, Resend, web push. The stand-ins live in `scripts/e2e` and never run in the app.
- **Needs setup:** sign-in email (SMTP) and email confirmation, real UPI ID, privacy contact, domain.
- **Missing:** SMS provider, map tiles, monitoring, CAPTCHA, a copy of uploaded photos and IDs (Supabase backups don't include Storage files, V).

## 3 and 4. Recommended provider and free alternative

| Need | Recommended | Free option | Exact limits of the free option | Business use when free |
|---|---|---|---|---|
| Hosting | Vercel Pro, $20 a month with $20 of usage (V) | Vercel Hobby | 100 GB transfer a month, cron once a day (V) | **No** (V) |
| Database, sign-in, files | Supabase Pro, $25 a month: 100,000 users, 8 GB disk, 100 GB files, 7 daily backups (V) | Supabase Free | 500 MB database, 1 GB files, 5 GB transfer, 50,000 users, 2 projects, pauses after a week idle (V). 500,000 edge calls (V, one page). Realtime limit not found | Nothing found against it, but unsafe for live use |
| Email | Resend | Resend Free | 3,000 a month **and** 100 a day, 3 domains (V; older posts say 1 domain) | Nothing found against it |
| Email, second choice | Brevo | Brevo Free | 300 a day, no carry-over (V) | Nothing found against it |
| Website AI | Gemini 3.5 Flash-Lite paid: $0.30 per million tokens in, $2.50 out (V) | Gemini free tier | Daily limits change by account. **Google may use the text to improve its products** (V) | Read Google's terms first |
| AI gateway | Not needed | Vercel AI Gateway | $5 credit every 30 days, fewer models, **ends when you buy credit** (V). A trial-sized allowance, not a base to build on | Follows the Vercel plan |
| Open-source AI | Not needed | Model on your own server | No licence fee for many models, but the server costs more than Gemini at this size (A) | Depends on the model's licence |
| Map tiles | OpenFreeMap (needs a code change), or Stadia Starter $20 a month (V) | OpenFreeMap | No request limit, no key, no promise of uptime (V). Vector tiles, so our Leaflet map needs an extra library | **Yes** (V) |
| Map tiles, not suitable | None | Stadia Free, 200,000 credits a month | Non-commercial or testing only (V) | **No** |
| | | MapTiler Free, 100,000 requests a month | Terms say non-commercial; the pricing page lists commercial use (V, conflicting) | **Ask them in writing** |
| | | openstreetmap.org tiles | Run on donations, best effort, can block you, no bulk use (V) | Not free hosting for a business |
| Address search | None yet: people type the address, drop a pin or use GPS | Nominatim public server | 1 request a second for the whole app; **search-as-you-type is banned** (V) | Allowed within that limit |
| Routes, arrival time | None yet: the Google Maps link is enough | OSRM demo server | 1 request a second (V) | **No** (V) |
| Speech | Web Speech, as now | Same | Not in every browser. **Audio may leave the phone for the browser maker's server** (V). Chrome 139 and later can be told to stay on the device if the language pack is there (V) | Free to us |
| Speech, alternative | None | Whisper (open source) | No licence fee, but we would receive and store voice, and pay for a server | Yes, by its licence (T) |
| Alerts | In-app and web push, as now | Same | iPhones need the site added to the Home Screen first. People can refuse | Free |
| Alerts, alternative | None | Firebase Cloud Messaging | No cost (V). Adds a Google project for the same result | Yes |
| WhatsApp | `wa.me` link, as now | Same | A person has to answer. Nothing is automatic | Free |
| SMS code | Indian provider such as MSG91, only if phone sign-in is wanted | None | No free commercial SMS found | Not available |
| CAPTCHA | Cloudflare Turnstile. Supabase Auth supports it | Turnstile Free | 20 widgets, unlimited checks (V) | Nothing found against it |
| Error monitoring | Sentry | Sentry Developer | 1 user, 5,000 errors a month, 30 days (V) | Nothing found against it |
| Analytics | Admin → Reports, already built | Same | Counts bookings, not visitors | Free |
| Scheduling | pg_cron, as now | Same | Stops while a Free project is paused | Free |

**Permanent, limited or trial?** Permanent with no quota: in-app alerts, web push, `wa.me`, pg_cron, direct UPI, Web Speech, Turnstile. Free up to a limit: Resend, Brevo, Gemini, Sentry, Supabase Free. Trial-sized: AI Gateway credit. Any provider can change its terms.

## 5. What must stay paid or cost per use

- **Razorpay:** 2% plus 18% GST on the fee, so 2.36%, UPI included (V). There is no monthly fee in that plan. A Razorpay post mentions a 0% offer for new merchants and a new charge on some large UPI payments (T). Ask Razorpay before relying on either. **UPI through a gateway is not "completely free".** Test mode is free but moves no money.
- **Direct UPI:** no provider fee, but staff must find each payment in the bank. That takes time and grows with volume. Your bank decides any business-account charges.
- **WhatsApp messages we start:** charged per delivered template. India: utility about ₹0.12 to ₹0.15, marketing about ₹0.86 to ₹1.09 (T, sources differ). Replies within 24 hours of the customer's message are free (V). Meta decides whether the thank-you is utility or marketing. There is no free automated WhatsApp to rely on.
- **SMS:** about ₹0.10 to ₹0.45 each (T). India also needs DLT registration, about ₹5,900 once (T, one source). Firebase lists $0.07 per SMS to India, the first 10 a day free (V, old page).
- **Hosting and database**, as above.

## 6. Security and privacy

| Service | Risk | What the app does, or must do |
|---|---|---|
| Payments | A screenshot or "I paid" tap is not proof | Only a signed Razorpay message checked by the server, or staff finding the money, marks a payment paid. **Never replace this** |
| Test and live payments | Mixing keys | Test keys are ignored on the live site. Keep it that way |
| Gemini free | Text may be used by Google | Numbers, emails, links and booking IDs are removed first. Names can't be found reliably, so people are asked not to type them. Use the paid tier before adding more data |
| Any AI | Invented prices, Pros or payment status | Booking facts come from the database. Replies that claim an unsupported price, payment or confirmation are held back. Admin AI is suggestions only |
| Email | Fake senders, spam folder | Set SPF and DKIM on your own domain. Put no codes or full addresses in emails |
| Speech | Voice may go to Google or Apple | The privacy page says so. We store text only |
| Maps | Tile server sees the visitor's IP and area | Name the provider on the privacy page before switching maps on |
| WhatsApp | Unofficial tools can get the number banned | Official API or a plain link only |
| Sign-in | A free shortcut could let strangers in | Don't change codes, passwords or confirmation to save money |
| Free Supabase | Pause or data loss | Move to Pro before launch, and copy Storage files separately |

## 7. Cost per month

Assumptions (A): about 15 emails per booking (we counted 7 to 11 for the customer, 3 to 5 for the Pro and 2 to 3 per staff member, if everyone has an email address), 10 MB of photos, ₹350 paid per booking, one thank-you message.

| | 0 to 50 bookings | 50 to 200 | 200 to 1,000 |
|---|---|---|---|
| Vercel Pro | $20 | $20 | $20, plus any extra usage |
| Supabase Pro | $25 | $25 | $25. Photos: up to 10 GB more each month, 100 GB included |
| Email (Resend) | $0: up to 750 | $0 up to about 200 bookings. **The 100 a day limit comes first: about 6 bookings in one day** | $20: up to 15,000 |
| Gemini | $0, or under $1 paid | $0, or under $1 paid | about $1 to $5 paid |
| Maps (OpenFreeMap) | $0 | $0 | $0 |
| **Fixed total** | **$45, about ₹4,050** | **$45 to $65, about ₹4,050 to ₹5,850** | **$65 to $70, about ₹5,850 to ₹6,300** |
| Razorpay, if every rupee is paid online | up to ₹413 | up to ₹1,652 | up to ₹8,260 |
| Direct UPI | ₹0 and staff time | ₹0 and staff time | ₹0, but checking by hand gets hard |
| WhatsApp thank-you, if used | up to ₹55 | up to ₹220 | ₹115 to ₹1,090 |
| SMS codes, if used (1.5 per booking) | up to ₹34 | up to ₹135 | up to ₹675 |

**Is free enough for a small launch?** By size, nearly: 1 GB of files fills after about 100 bookings. By rules and safety, no: see "Short answer".

## 8. Environment variables and setup

Put secrets only in Vercel → Settings → Environment Variables, or in Supabase. Never in the code or a chat. Test keys go under Preview, live keys under Production. Redeploy after a change.

| Service | Variables | Steps |
|---|---|---|
| Supabase | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Set. Upgrade in Billing |
| Sign-in email | None: Supabase → Authentication → SMTP | Buy a domain, verify it in Resend, enter the SMTP details, send a test, then turn on Confirm email |
| Job email | `RESEND_API_KEY`, `NOTIFICATIONS_FROM_EMAIL` | Same Resend account |
| Alert runner | `CRON_SECRET` | Set |
| Direct UPI | None: Admin → Settings → Business UPI ID | Enter the real ID, pay ₹1 to test |
| Razorpay | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Business checks at Razorpay, then the webhook in DEPLOY.md |
| Gemini | `GEMINI_API_KEY`, optional `GEMINI_MODEL` | Key from Google AI Studio, then Admin → Settings → Test |
| Anthropic | `ANTHROPIC_API_KEY`, `WHATSAPP_AI_MODEL` | Only if WhatsApp AI is wanted |
| WhatsApp link | `NEXT_PUBLIC_DISPATCH_WHATSAPP` | A business number |
| WhatsApp API | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_SERVICE_THANKS`, `WHATSAPP_TEMPLATE_LANGUAGE` | DEPLOY.md step 7 |
| Maps | `NEXT_PUBLIC_MAP_TILE_URL`, `NEXT_PUBLIC_MAP_ATTRIBUTION`, `NEXT_PUBLIC_MAP_DEFAULT_CENTER` | Works today with picture tiles such as Stadia. OpenFreeMap needs the change in Phase 2 |
| Web push | None | Keys are made by the app |
| SMS | None: Supabase → Authentication → Phone | DLT first, then the provider's details |
| Turnstile, Sentry | None yet | Need code first |

## 9. Plan

**Phase 1: no cost**
1. Real UPI ID and privacy contact.
2. Keep in-app alerts, web push, the WhatsApp link and browser speech as they are.
3. Test web push and speech on one Android and one iPhone.
4. Shrink photos on the phone before upload. Small code change; makes storage last several times longer.
5. Send fewer emails: only the steps that need action. Needs your decision on which.

**Phase 2: safe free tiers**
1. Domain, then Resend for sign-in and job emails. Then turn on Confirm email.
2. Turnstile on sign-up, sign-in and password reset.
3. Sentry with personal data removed.
4. OpenFreeMap: add the map library, allow its address in the security policy, test on slow phones.
5. Gemini free for the help chat only, if you accept Google's data terms. Otherwise paid.

**Phase 3: when the business starts and grows**
1. **Before the first real customer:** Vercel Pro and Supabase Pro.
2. Razorpay live when checking payments by hand takes too long.
3. Resend Pro near 6 bookings a day.
4. WhatsApp API and SMS only if customers ask for them.
5. A regular copy of Storage files.

## 10. Safe now, or needs your approval

| Safe to do now | Needs your decision first |
|---|---|
| Phone tests of push and speech | Business: Vercel Pro, Supabase Pro, domain, which emails to send |
| Photo shrinking | Payment: real UPI ID, Razorpay account, what to do if a fee changes |
| Turnstile and Sentry code, switched off until keys exist | Legal: privacy text for any new provider (maps, Sentry, Google), Gemini free data use, DLT registration, WhatsApp consent |
| OpenFreeMap on a preview | Security: turning on Confirm email, any change to sign-in. **Each needs its own plan and test. Nothing here was changed** |

## Sources

- Hosting: [Vercel fair use](https://vercel.com/docs/limits/fair-use-guidelines), [terms](https://vercel.com/legal/terms), [pricing](https://vercel.com/pricing), [cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing), [AI Gateway pricing](https://vercel.com/docs/ai-gateway/pricing)
- Database: [Supabase pricing](https://supabase.com/pricing), [billing](https://supabase.com/docs/guides/platform/billing-on-supabase)
- Email: [Resend pricing](https://resend.com/pricing), [limits](https://resend.com/docs/knowledge-base/account-quotas-and-limits), [Brevo free plan](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan)
- AI: [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)
- Maps: [OpenFreeMap terms](https://openfreemap.org/tos/), [Stadia pricing](https://stadiamaps.com/pricing/), [MapTiler terms](https://www.maptiler.com/terms/cloud/), [MapTiler pricing](https://www.maptiler.com/cloud/pricing/), [OSM tile policy](https://operations.osmfoundation.org/policies/tiles/), [Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/), [OSRM demo server](https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server)
- Speech: [MDN SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition), [on-device](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally), [Chrome 139](https://developer.chrome.com/release-notes/139)
- Messages: [Firebase pricing](https://firebase.google.com/pricing), [SMS prices](https://cloud.google.com/identity-platform/pricing), [India SMS costs](https://productgrowth.in/numbers/sms-otp-cost-india/), [DLT guide](https://productgrowth.in/insights/consumer/sms-dlt-registration-india/)
- Payments: [Razorpay pricing](https://razorpay.com/pricing/)
- Protection: [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/), [Sentry pricing](https://sentry.io/pricing/)
