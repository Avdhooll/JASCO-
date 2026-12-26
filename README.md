# JASCO Marketplace — enhanced storefront build

This package contains the updated standalone frontend and the database setup required for a shared product catalogue.

## What changed

- Products saved from Administration are added to a **Just added** section on the storefront and sorted to the top of recommended/newest listings.
- Product photographs now support remote HTTPS URLs as well as embedded local images, so images stored in cloud storage render properly.
- Optional Supabase integration synchronises products and supply partners across devices. Customer pages poll for catalogue changes every 30 seconds and refresh when the page regains focus. Open tabs on the same browser also synchronise through browser storage events.
- Product images are resized before upload to reduce bandwidth and local storage pressure.
- Product details are validated before publishing, and failed cloud publishing is reported instead of showing a false success.
- The admin password handler no longer treats an incorrect password as a successful login.
- Added a web-app manifest, install icon and service-worker file for the PWA shell.

## Important: shared product publishing needs Supabase setup

The HTML file is still usable as a local preview without Supabase. In that mode, product changes are stored only in that browser/device. On the first signed-in administrator session after backend setup, the app also migrates the products and partners already stored in that browser into Supabase. To publish new products for all customers, complete these steps first.

### 1. Create a Supabase project

Create a project in Supabase and wait for its database to finish provisioning. In Project Settings / API, copy the Project URL and the public `anon` or `publishable` key.

The public key may be used in a browser only because the SQL below enables Row Level Security and limits write access to an authenticated user carrying the admin app-metadata role. Never use the `service_role` or secret key in the HTML file. The app sends modern `sb_publishable_...` keys in the `apikey` header only; the signed-in administrator's Supabase access token is sent as the `Authorization` bearer token for protected catalogue changes.

### 2. Create the tables and image bucket

Open **SQL Editor** in the Supabase dashboard, paste the full contents of `supabase/schema.sql`, and run it. Then run `supabase/ranking.sql` once to enable the shared Top Ranking feature.

This creates the products and partners tables, indexes, row-level security policies, secure server-side payment-order tables and public image bucket. Products and partners are publicly readable; writes are restricted to signed-in JASCO admins. Payment-order tables have no browser access; Supabase Edge Functions access them with a server-held secret key.

### 3. Create and authorise the JASCO administrator

In Supabase Authentication, create the administrator user with the email/password that should be used on the JASCO Administration login screen.

Then, in SQL Editor, run the following statement after replacing the email with the administrator's exact email address:

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
where lower(email) = lower('YOUR_ADMIN_EMAIL');
```

Confirm that exactly one row was updated. Sign out and sign back in to JASCO Administration after this change. Do not put admin role information in `user_metadata`; users can edit their own user metadata. The policies check the server-controlled `app_metadata` claim.

### 4. Add the public project settings to index.html

Near the top of `index.html`, find:

```js
window.JASCO_BACKEND_CONFIG = window.JASCO_BACKEND_CONFIG || {
  supabaseUrl: '',
  supabaseAnonKey: ''
};
```

Fill in your Supabase Project URL and public anon/publishable key:

```js
window.JASCO_BACKEND_CONFIG = window.JASCO_BACKEND_CONFIG || {
  supabaseUrl: 'https://YOUR_PROJECT_ID.supabase.co',
  supabaseAnonKey: 'YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY'
};
```

Only the URL and public key belong here. Never paste the database password, service-role key, payment-provider secret, or any secret API key.

### 5. Deploy to Render

Push the contents of this folder to the root of your GitHub repository. In Render, create a **Static Site** connected to that repository and use:

| Setting | Value |
|---|---|
| Branch | `main` (or your repository's default branch) |
| Root Directory | leave blank |
| Build Command | leave blank |
| Publish Directory | `.` |

The repository root must contain `index.html`, `manifest.webmanifest`, `sw.js`, and `icon-192.png` / `icon-512.png`.

### 6. Test product publishing

1. Open the public Render URL over HTTPS.
2. Open Administration and sign in using the Supabase administrator account.
3. Add a product with a title, valid price, category, supply partner, description and picture.
4. Confirm that it appears in **Just added** and **All products** on the storefront.
5. Open the site in another browser/device. The product should load from Supabase; an already-open page refreshes its catalogue within about 30 seconds or when it regains focus.
6. Edit and delete a test product to confirm those operations also sync.

## Current scope and remaining production work

This update makes the **product catalogue, supply partner records and product images** shareable across devices. The Paystack addition creates server-side payment-order records and verifies transfers using Supabase Edge Functions. However, JASCO customer accounts, chat/messages, expenses, customer location data, customer-facing order history, and the admin fulfilment screen are still browser-local. The server-side payment-order record is authoritative for payment confirmation, but it is not yet a complete cross-device fulfilment dashboard.

Before accepting live customer orders, complete customer authentication, cross-device order history and the admin fulfilment console, delivery-fee calculation, backups, monitoring, privacy controls and end-to-end tests. Do not rely on the demo admin login when Supabase is not configured.

## Technical notes

- Catalogue updates are individual database-row operations, not a whole-catalogue JSON overwrite, reducing the risk of one update replacing another admin's product list.
- Supabase RLS is the security boundary; hiding admin UI controls is not considered authorisation.
- Product image URLs are public because product photographs are intended for public storefront display. Do not upload customer identity documents or private files to this bucket.

## Checkout and order-tracking UI refresh (24 December 2026)
- Refined mobile-first checkout inspired by the supplied Nana screenshots, while retaining JASCO branding and the JASCO-owned marketplace model.
- Added structured Contact and Delivery sections, optional email, landmark and rider instructions, plus a clearer order summary.
- Expanded order details with a vertical Order → Payment → Delivery timeline, delivery/contact details, and bank-transfer instructions with copy buttons.
- The Paystack build replaces the previous manual payment-report/approval flow with temporary Pay with Transfer accounts and server-side verification. Checkout now requires an email because Paystack's Charge API needs one. The receipt QR now contains a signed order code rather than a private bearer token.
- Customer account sign-in and order history are still local to the current browser. Paystack payment orders are server-backed only after the Supabase Edge Functions and webhook are deployed as described in `README-PAYSTACK.md`.

## JASCO Lens — visual product search

The storefront header now places the cart beside the JASCO logo and moves the product search field onto its own row below the logo. The cart has been removed from the bottom navigation, leaving Home, Categories, Chat and Account. The search field includes a JASCO Lens camera control. On mobile, tapping it opens the rear-camera preview when the browser supports `getUserMedia`; customers can also choose an existing photo or use the device camera picker. Camera streams are stopped when the Lens closes or the page is left.

Photo capture and selection are implemented in the frontend. Actual product recognition requires a private server endpoint because the browser cannot reliably identify products from pixels using the catalogue's text-only data. Configure the endpoint before deployment:

```js
window.JASCO_VISUAL_SEARCH_CONFIG = {
  endpoint: '/api/catalogue/visual-search'
};
```

The endpoint accepts `multipart/form-data` with an `image` file field and should return JSON in this form:

```json
{
  "queryText": "black wireless headphones",
  "matches": [
    { "productId": 123, "score": 0.96 },
    { "productId": 456, "score": 0.82 }
  ]
}
```

The frontend resolves returned product IDs against the active JASCO catalogue; it does not trust arbitrary product details from the recognition service. The endpoint should authenticate/rate-limit requests, validate file type and size, delete temporary image uploads, and compare the image against JASCO's actual catalogue. Any vision-model provider secret must stay on the server and must never be added to this HTML file. Until that endpoint is connected, the camera and photo picker open and show a clear setup message rather than pretending an image has been identified.


## Paystack bank transfer integration

This build includes Paystack Pay with Transfer frontend support and Supabase Edge Functions. Read `README-PAYSTACK.md` carefully before accepting payments. Live checkout remains disabled until the Supabase project, shared product catalogue, server-side secrets and Paystack webhook are deployed and tested.
