import { assertConfigured, assertOrigin, db, isOptions, json, verifyReceiptCode } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (isOptions(req)) return json(req, { ok: true });
  if (req.method !== "POST") return json(req, { error: "Method not allowed." }, 405);
  try {
    assertConfigured(); assertOrigin(req);
    const body = await req.json();
    const token = String(body.receiptToken || "");
    if (token.length < 80 || token.length > 100) return json(req, { valid: false, message: "Invalid receipt code." }, 400);
    const orderNumber = await verifyReceiptCode(token);
    if (!orderNumber) return json(req, { valid: false, message: "Invalid receipt signature." }, 400);
    const rows = await db(`jasco_orders?order_number=eq.${encodeURIComponent(orderNumber)}&payment_status=eq.paid&select=order_number,customer_name,delivery_address,amount_kobo,paid_at`);
    const order = Array.isArray(rows) ? rows[0] : null;
    if (!order) return json(req, { valid: false, message: "Receipt not found or payment is not confirmed." }, 404);
    return json(req, { valid: true, paymentStatus: "verified", orderId: order.order_number, customerName: order.customer_name, address: order.delivery_address, total: Number(order.amount_kobo) / 100, paidAt: order.paid_at });
  } catch (error) {
    console.error("jasco-verify-receipt", error);
    return json(req, { valid: false, message: error instanceof Error ? error.message : "Unable to verify receipt." }, 400);
  }
});
