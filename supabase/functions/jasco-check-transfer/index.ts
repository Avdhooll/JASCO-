import { assertConfigured, assertOrigin, db, isOptions, json, safeEqual, sha256, verifyPaystack, setPaid, makeReceiptCode } from "../_shared/common.ts";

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

    let status = order.payment_status;
    if (status === "pending" && order.paystack_reference) {
      try {
        const verified = await verifyPaystack(order.paystack_reference);
        if (verified.status === "success") {
          await setPaid(order, verified); status = "paid";
          order.paid_at = new Date().toISOString();
        } else if (["failed","abandoned"].includes(String(verified.status))) {
          status = "rejected";
          await db(`jasco_orders?order_number=eq.${encodeURIComponent(orderNumber)}&payment_status=eq.pending`, { method: "PATCH", body: JSON.stringify({ payment_status: "rejected", updated_at: new Date().toISOString() }) });
        }
      } catch (e) {
        // A pending transaction is normal until the customer's bank completes the transfer.
        console.warn("Paystack status lookup pending:", e instanceof Error ? e.message : e);
      }
      if (status === "pending" && order.transfer_expires_at && Date.parse(order.transfer_expires_at) < Date.now()) {
        status = "expired";
        await db(`jasco_orders?order_number=eq.${encodeURIComponent(orderNumber)}&payment_status=eq.pending`, { method: "PATCH", body: JSON.stringify({ payment_status: "expired", updated_at: new Date().toISOString() }) });
      }
    }
    const paid = status === "paid";
    return json(req, {
      paymentStatus: status,
      paidAt: paid ? (order.paid_at || new Date().toISOString()) : null,
      reference: paid ? (order.paid_reference || order.paystack_reference) : undefined,
      receiptToken: paid ? await makeReceiptCode(order.order_number) : undefined,
      expiresAt: order.transfer_expires_at,
    });
  } catch (error) {
    console.error("jasco-check-transfer", error);
    return json(req, { error: error instanceof Error ? error.message : "Unable to check payment." }, 400);
  }
});

