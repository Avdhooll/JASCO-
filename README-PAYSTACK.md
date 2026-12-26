# JASCO Paystack Bank Transfer integration

This package changes JASCO checkout to **Paystack Pay with Transfer only**. It creates a one-off temporary bank account for each order, valid for 30 minutes, and only marks an order as paid after Paystack confirms it server-side. A signed Paystack webhook is the primary confirmation; the customer's **I HAVE TRANSFERRED — CHECK PAYMENT** button also asks the server to verify the transaction directly.

## Important state of the uploaded project

- The uploaded standalone HTML and the ZIP's `index.html` are byte-for-byte identical.
- The project previously had a Flutterwave card/checkout placeholder, local-browser order records, and a manual Admin **Confirm payment** action. The Flutterwave checkout and the manual payment confirmation button have been removed from the payment flow.
- The catalogue already has optional Supabase tables, but customer accounts and orders were not server-backed. The new payment functions create a server-side order record and verify the product prices against `jasco_products`; this requires the shared Supabase catalogue to be configured and populated first.
- The current JASCO customer login is still browser-local. A private random order access token is used for checking the order/payment status. This is not a replacement for proper customer authentication and cross-device order history. Before a public launch, migrate customer login and the admin orders screen to the secured backend as a separate production step.

## Paystack feature requirement

The integration uses Paystack's Nigerian **Pay with Transfer / Create Charge** API (`POST https://api.paystack.co/charge`) with `bank_transfer.account_expires_at`. Paystack documents a minimum account lifetime of 15 minutes and a maximum of 8 hours; JASCO requests 30 minutes. Paystack sends `charge.success` and `bank.transfer.rejected` webhooks. See:

- https://paystack.com/docs/payments/payment-channels/
- https://paystack.com/docs/api/charge/

Confirm that **Pay with Transfer** is enabled for your Paystack merchant account before testing. Some accounts may need Paystack support to enable the channel.

## Setup

1. Create/configure your Supabase project. Run the full `supabase/schema.sql` in Supabase SQL Editor. The catalogue must have the same active products that are shown to customers.
2. Configure `JASCO_BACKEND_CONFIG` in `index.html` with the Supabase project URL and **public anon/publishable key** only (never the service-role/secret key). Modern `sb_publishable_...` and `sb_secret_...` keys are not JWTs: this build sends them in `apikey` only. A signed-in admin's user access token is sent separately as `Authorization` for admin-only database operations.
3. Install the Supabase CLI and link the project, then deploy the functions:

   ```sh
   supabase link --project-ref YOUR_PROJECT_REF
   supabase functions deploy jasco-create-transfer
   supabase functions deploy jasco-check-transfer
   supabase functions deploy jasco-retry-transfer
   supabase functions deploy jasco-paystack-webhook
   supabase functions deploy jasco-verify-receipt
   supabase functions deploy jasco-chat
   ```

   `jasco-chat` is optional; deploy it only when you want the Gemini-powered support assistant. Set `GEMINI_API_KEY` as a server-side Edge Function secret before enabling it.

4. Set function secrets (use your real values in your terminal, not in HTML, GitHub, or chat). Use the exact public Render/custom-domain origin, with no trailing slash, for `JASCO_ALLOWED_ORIGIN`:

   ```sh
   supabase secrets set PAYSTACK_SECRET_KEY=YOUR_PAYSTACK_SECRET_KEY
   supabase secrets set JASCO_ALLOWED_ORIGIN=https://YOUR-JASCO-DOMAIN
   supabase secrets set RATE_LIMIT_SALT=LONG_RANDOM_PRIVATE_VALUE
   supabase secrets set JASCO_RECEIPT_SIGNING_KEY=ANOTHER_LONG_RANDOM_PRIVATE_VALUE
   ```

   Supabase automatically supplies `SUPABASE_URL` and its server-side secret key to Edge Functions (`SUPABASE_SECRET_KEYS` in the current runtime, with a legacy service-role-key fallback in this code). Do not expose any Supabase secret key, `PAYSTACK_SECRET_KEY`, `RATE_LIMIT_SALT` or `JASCO_RECEIPT_SIGNING_KEY` in the browser.

5. In the Paystack Dashboard, set the webhook URL to:

   `https://YOUR_PROJECT_REF.supabase.co/functions/v1/jasco-paystack-webhook`

6. Confirm Paystack Pay with Transfer is enabled, then use Paystack test credentials and complete an end-to-end transfer test. Do not switch to live payments until webhook confirmation, wrong-amount/rejected behaviour, expiry handling, and the receipt QR are verified. Keep the receipt-signing key safe and stable; rotating it invalidates QR codes issued with the old key.

## Customer flow

- JASCO creates an order from the server's current catalogue prices; the browser does not choose the payable amount.
- Paystack returns a temporary bank account. JASCO displays bank, account name, account number, exact amount and expiry.
- The customer transfers the exact amount and taps **I HAVE TRANSFERRED — CHECK PAYMENT**.
- The server verifies the reference, exact kobo amount and NGN currency directly with Paystack. The signed webhook performs the same checks and is the primary automatic confirmation mechanism.
- Once paid, the customer sees a JASCO receipt and a QR code containing the order number plus a server-generated HMAC signature. It is not a bearer secret; the QR renderer does not receive a private access token. The signature can be checked using `jasco-verify-receipt`.
- A screenshot or customer button press alone never changes an order to paid. If a 30-minute transfer account expires or is rejected, the customer can request a new temporary account for the same order; JASCO checks the previous reference before issuing one. If a 30-minute transfer account expires or is rejected, the customer can request a new temporary account for the same order; JASCO first checks the previous reference before issuing it.

## Known production work not included in this payment patch

- Customer login is still local to the browser; there is not yet cross-device account/order history.
- The existing Admin Orders screen is not yet a secure live operations console for orders from every customer's device. The payment rows are stored in Supabase, but JASCO needs an authenticated admin-orders view before operating fulfilment at scale.
- Delivery-fee calculation is not integrated; the current checkout's total is the product subtotal only.
- A rider-role authorization workflow and a secure mark-delivered endpoint are not implemented in this patch. The QR can validate payment/receipt, but it does not grant delivery-completion access.
- Add monitoring, backups, alerting, and an appropriate privacy policy before accepting live customer orders.

Do not accept live payments until the above production items are addressed and the test-mode flow has passed.
