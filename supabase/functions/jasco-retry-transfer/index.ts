import { assertConfigured, assertOrigin, db, isOptions, json, safeEqual, sha256, verifyPaystack, setPaid, makeReceiptCode, paystack } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (isOptions(req)) return json(req, { ok: true });
  if (req.method !== "POST") return json(req, { error: "Method not allowed." }, 405);
  try {
    assertConfigured(); assertOrigin(req);
    const body = await req.json();
    const orderNumber = String(body.orderNumber || "");
    const accessToken = String(body.accessToken || "");
    if (!/^JASCO-[0-9]{8}-[A-F0-9]{8}$/.test(orderNumber) || accessToken.length < 30 || accessToken.length > 100) return json(req, { error: "Invalid order reference or access token." }, 400);
    const rows = await db(`jasco_orders?order_number=eq.${encodeURIComponent(orderNumber)}&select=*`);
    const order = Array.isArray(rows) ? rows[0] : null;
    if (!order || !safeEqual(await sha256(accessToken), order.access_token_hash)) return json(req, { error: "Order not found or access denied." }, 404);
    if (order.payment_status === "paid") return json(req, { paymentStatus: "paid", paidAt: order.paid_at, reference: order.paid_reference || order.paystack_reference, receiptToken: await makeReceiptCode(order.order_number) });

    if (order.payment_status === "pending" && (!order.transfer_expires_at || Date.parse(order.transfer_expires_at) > Date.now())) {
      return json(req, { error: "Your current transfer account is still active. Use it to complete payment." }, 409);
    }
    if (!["pending", "expired", "rejected", "initialization_failed"].includes(order.payment_status)) {
      return json(req, { error: "This order cannot be retried in its current payment state." }, 409);
    }
    // Always check the previous reference before renewal, including an attempt already labelled expired.
    if (order.paystack_reference) {
      try {
        const verified = await verifyPaystack(order.paystack_reference);
        if (verified.status === "success") {
          await setPaid(order, verified, order.paystack_reference);
          return json(req, { paymentStatus: "paid", paidAt: new Date().toISOString(), reference: order.paid_reference || order.paystack_reference, receiptToken: await makeReceiptCode(order.order_number) });
        }
      } catch (e) {
        console.warn("Old Paystack reference could not be verified before renewal:", e instanceof Error ? e.message : e);
        return json(req, { error: "We could not safely verify the previous transfer attempt yet. Please contact JASCO support before retrying." }, 503);
      }
    }

    const reference = `jasco-${Date.now()}-${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const charge = await paystack("/charge", { method: "POST", body: JSON.stringify({
      email: order.customer_email, amount: String(order.amount_kobo), currency: "NGN", reference,
      bank_transfer: { account_expires_at: expiresAt },
      metadata: { jasco_order_number: order.order_number, customer_name: order.customer_name },
    }) });
    if (charge.status !== "pending_bank_transfer" || !charge.account_number || !charge.bank?.name) throw new Error("Paystack did not return a new transfer account. Confirm Pay with Transfer is enabled.");
    const allReferences = [...new Set([...(Array.isArray(order.payment_attempt_references) ? order.payment_attempt_references : []), ...(order.paystack_reference ? [order.paystack_reference] : []), reference])];
    await db(`jasco_orders?order_number=eq.${encodeURIComponent(orderNumber)}`, {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ payment_status: "pending", paystack_reference: reference, payment_attempt_references: allReferences, transfer_bank_name: charge.bank.name, transfer_account_name: charge.account_name || "", transfer_account_number: charge.account_number, transfer_expires_at: charge.account_expires_at || expiresAt, updated_at: new Date().toISOString() }),
    });
    return json(req, { paymentStatus: "pending", transfer: { reference, bankName: charge.bank.name, accountName: charge.account_name || "", accountNumber: charge.account_number, expiresAt: charge.account_expires_at || expiresAt } });
  } catch (error) {
    console.error("jasco-retry-transfer", error);
    return json(req, { error: error instanceof Error ? error.message : "Unable to renew transfer account." }, 400);
  }
});
