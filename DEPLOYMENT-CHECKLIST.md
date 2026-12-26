# JASCO Marketplace — deployment checklist

This repository is a static storefront plus Supabase SQL and Edge Functions. The public website can be hosted as a Render Static Site; Supabase hosts the database, authentication, storage, and server-side functions. The source package does not contain private credentials.

## Before uploading to GitHub

- Keep `.env`, `supabase/functions/.env`, Paystack secret keys, Supabase secret/service-role keys, Gemini API keys, and signing keys out of GitHub.
- The only Supabase value that belongs in `index.html` is the project URL and public anon/publishable key in `JASCO_BACKEND_CONFIG`.
- Do not enable live payments merely by adding a Paystack key. Finish the Paystack and Supabase setup and test the complete flow first.

## GitHub and Render

1. Extract the ZIP.
2. Upload the contents of the `JASCO_Marketplace_Lens_Refined` folder to the root of a GitHub repository. `index.html`, `manifest.webmanifest`, `sw.js`, both icon files, `supabase/`, and the README files must remain at the repository root/paths shown.
3. In Render, create a Static Site linked to that repository.
4. Use the `main` branch (or the branch you uploaded), leave Root Directory empty, leave Build Command empty, and set Publish Directory to `.`.
5. Open the Render URL over HTTPS and verify the home page loads.

## Supabase setup

Follow `README.md` and `README-PAYSTACK.md` in order. In short:

1. Create the Supabase project.
2. Run `supabase/schema.sql`, then run `supabase/ranking.sql` once.
3. Create a Supabase Auth administrator and set `app_metadata.role` to `admin` using the SQL command in `README.md`.
4. Put the project URL and public key in `JASCO_BACKEND_CONFIG` in `index.html`.
5. Deploy the five payment/receipt functions listed in `README-PAYSTACK.md`. Deploy `jasco-chat` separately only when enabling Gemini support.
6. Set `PAYSTACK_SECRET_KEY`, `JASCO_ALLOWED_ORIGIN`, `RATE_LIMIT_SALT`, and `JASCO_RECEIPT_SIGNING_KEY` in Supabase Edge Function secrets. Add `GEMINI_API_KEY` only if deploying `jasco-chat`.
7. Configure the Paystack webhook URL and verify Pay with Transfer is enabled for the merchant account.

## Features that still need their own production completion

- Customer login, account profiles, chat history, customer order history, and expenses still use browser-local storage. They do not follow a customer across devices or browsers.
- The admin order/fulfilment screen is not yet connected to the server-side Paystack order table. The rider scanner verifies a paid receipt but does not authorise or record a delivery completion.
- Delivery charges are not included in checkout totals. Set up the delivery pricing and ensure the final full amount is confirmed before requesting payment.
- JASCO Lens captures and uploads the product photo only when a visual-search endpoint is configured. The secure image-recognition service is not included or active in this repository yet.
- The Gemini chat function requires a server-side `GEMINI_API_KEY` secret and needs abuse/rate-limit monitoring before public use.
- Add privacy policy review, returns/refunds policy, backups, monitoring, operational alerts, and end-to-end device testing before live trading.

## Recommended test sequence

Test the storefront and Supabase catalogue first. Next test Paystack in test mode with a successful transfer, wrong/failed transfer, expiry, retry, webhook redelivery, and QR scanning. Finally test a real customer account, a separate device, admin access, delivery workflow, and refunds before considering production launch.
