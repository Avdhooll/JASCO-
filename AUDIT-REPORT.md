# JASCO Marketplace v6 — source audit

## What was reviewed

The uploaded ZIP archive and standalone HTML were inspected. The standalone HTML matched the ZIP archive's `index.html` byte-for-byte. The ZIP contains the storefront/PWA, Supabase SQL, and six Edge Functions (five payment/receipt functions plus the optional Gemini support-chat function).

## Corrections included in this package

- Corrected Supabase modern secret-key handling in the Edge Functions: modern `sb_secret_...` API keys are sent as `apikey` and are not incorrectly sent as JWT bearer tokens. Legacy service-role JWT handling remains supported.
- Corrected browser-side Supabase API-key headers so publishable keys are used as API keys, while only a signed-in administrator's actual user access token is sent as the bearer token for protected catalogue operations.
- Removed the frontend/demo admin credential fallback. Administration stays locked until Supabase is configured and an authenticated account with the server-controlled `app_metadata.role = admin` claim signs in.
- Changed new orders to start in the `placed` state rather than appearing completed.
- Replaced QR bearer-token exposure with a server-signed receipt code. The QR code now contains the order reference and an HMAC signature; the private order-access token is not sent to the QR-image service.
- Updated the service-worker cache version and deployment instructions.
- Made the Top Ranking SQL policy setup safe to rerun.

## Checks performed

- HTML parser: passed.
- Static local asset references: no missing file references found.
- Inline browser JavaScript: `node --check` passed.
- Supabase Edge Function TypeScript: all seven TypeScript files passed TypeScript syntax transpilation.
- A full browser runtime test could not be completed in this environment. Deno/Supabase deployment and live Paystack webhook testing were not performed.

## Important work still required before live trading

This package is a reviewed source/deployment package, **not a certification that JASCO is production-ready**. The uploaded source still has these functional gaps:

1. Customer sign-in, customer profiles, customer chat history, customer order history, location data and expenses are stored in the current browser's local storage. They are not shared across devices.
2. The Admin Orders/fulfilment screen is not wired to the server-side Paystack order table. The current rider scanner can verify a paid receipt, but the mark-delivered action is local-only and is not a secure rider workflow.
3. Delivery fees are not included in the checkout total. JASCO must define and implement delivery pricing before accepting paid orders.
4. JASCO Lens camera capture is implemented, but the server-side image-recognition/catalogue-matching endpoint is not included or configured. The Lens photo will not identify products until that endpoint is completed.
5. The Gemini support-chat function requires a server-side `GEMINI_API_KEY` and needs abuse/rate-limit monitoring before public use.
6. Refunds, privacy-policy review, monitoring, operational alerts, database backups and full end-to-end device tests still need to be completed.

## Required setup before testing Paystack

- Create and configure the Supabase project.
- Run `supabase/schema.sql` and `supabase/ranking.sql` in the Supabase SQL Editor.
- Configure the Supabase project URL and public anon/publishable key in `JASCO_BACKEND_CONFIG` in `index.html`.
- Create an Auth administrator and grant the `app_metadata.role = admin` claim using the instructions in `README.md`.
- Deploy the five payment/receipt Edge Functions and configure their server-side secrets as shown in `README-PAYSTACK.md`.
- Configure the Paystack webhook and confirm that Pay with Transfer is enabled for the merchant account.
- Test successful transfer, wrong amount, rejection, expiry, retry, webhook redelivery and QR receipt verification with Paystack test credentials before enabling live payments.

Never commit Paystack secrets, Supabase secret/service-role keys, Gemini keys, database passwords or receipt-signing secrets to GitHub. The included `.env.example` is only a blank template.
