import { PAYSTACK_SECRET, assertConfigured, db, json, paystackWebhookSignature, safeEqual, verifyPaystack, setPaid } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  try {
    assertConfigured();
    const raw = await req.text();
    const signature = req.headers.get("x-paystack-signature") || "";
    const expected = await paystackWebhookSignature(raw);
    if (!signature || !safeEqual(signature.toLowerCase(), expected.toLowerCase())) return new Response("Invalid signature", { status: 401 });
    const event = JSON.parse(raw);
    const reference = String(event?.data?.reference || "");
    if (!reference) return new Response("OK", { status: 200 });
    let rows = await db(`jasco_orders?paystack_reference=eq.${encodeURIComponent(reference)}&select=*`);
    let order = Array.isArray(rows) ? rows[0] : null;
    if (!order) {
      rows = await db(`jasco_orders?payment_attempt_references=cs.%7B${encodeURIComponent(reference)}%7D&select=*`);
      order = Array.isArray(rows) ? rows[0] : null;
    }
    if (!order || order.payment_status === "paid") return new Response("OK", { status: 200 });
    if (event.event === "charge.success") {
      const verified = await verifyPaystack(reference);
      await setPaid(order, verified, reference);
    } else if (event.event === "bank.transfer.rejected") {
      if (order.payment_status !== "paid") await db(`jasco_orders?paystack_reference=eq.${encodeURIComponent(reference)}&payment_status=neq.paid`, { method: "PATCH", body: JSON.stringify({ payment_status: "rejected", updated_at: new Date().toISOString() }) });
    }
    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("jasco-paystack-webhook", error);
    return new Response("Webhook processing failed", { status: 500 });
  }
});
