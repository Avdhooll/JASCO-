import { assertConfigured, assertOrigin, db, isOptions, json, randomToken, sha256, paystack } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (isOptions(req)) return json(req, { ok: true });
  if (req.method !== "POST") return json(req, { error: "Method not allowed." }, 405);
  try {
    assertConfigured(); assertOrigin(req);
    const body = await req.json();
    const c = body?.customer || {};
    const name = String(c.name || "").trim();
    const phone = String(c.phone || "").trim();
    const email = String(c.email || "").trim().toLowerCase();
    const address = String(c.address || "").trim();
    if (name.length < 2 || name.length > 120 || phone.length < 7 || phone.length > 24 || address.length < 5 || address.length > 400 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json(req, { error: "Enter a valid name, phone number, email address, and delivery address." }, 400);
    }
    if (String(c.landmark || "").length > 200 || String(c.riderNote || "").length > 500) return json(req, { error: "Delivery notes are too long." }, 400);
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 30) return json(req, { error: "Your cart is empty or contains too many different items." }, 400);
    const quantities = new Map<number, number>();
    for (const row of body.items) {
      const id = Number(row.productId), qty = Number(row.qty);
      if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(qty) || qty < 1 || qty > 20) return json(req, { error: "One or more cart items are invalid." }, 400);
      quantities.set(id, (quantities.get(id) || 0) + qty);
    }
    const ids = [...quantities.keys()];
    const products = await db(`jasco_products?id=in.(${ids.join(",")})&active=eq.true&select=id,name,price,partner_id`);
    if (!Array.isArray(products) || products.length !== ids.length) return json(req, { error: "One or more products are no longer available. Refresh your cart and try again." }, 409);
    const byId = new Map(products.map((p: any) => [Number(p.id), p]));
    const orderItems = ids.map((id) => {
      const p: any = byId.get(id);
      const qty = quantities.get(id)!;
      const unitPriceKobo = Math.round(Number(p.price) * 100);
      if (!Number.isSafeInteger(unitPriceKobo) || unitPriceKobo <= 0) throw new Error("A product price is invalid in the shared catalogue.");
      return { productId: id, name: p.name, price: unitPriceKobo / 100, qty, partnerId: p.partner_id };
    });
    const amountKobo = orderItems.reduce((sum, item) => sum + Math.round(item.price * 100) * item.qty, 0);
    if (amountKobo < 10000) return json(req, { error: "Paystack Pay with Transfer requires a minimum order of ₦100." }, 400);
    if (amountKobo > 1000000000) return json(req, { error: "The order amount is above the supported payment limit." }, 400);

    // Rate-limit public order creation by a one-way hash of the caller IP.
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("cf-connecting-ip") || "unknown";
    const salt = Deno.env.get("RATE_LIMIT_SALT") || "";
    if (!salt) throw new Error("RATE_LIMIT_SALT is not configured.");
    const ipHash = await sha256(`${salt}:${ip}`);
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const recent = await db(`jasco_payment_rate_limits?ip_hash=eq.${ipHash}&created_at=gte.${encodeURIComponent(since)}&select=id`);
    if (Array.isArray(recent) && recent.length >= 5) return json(req, { error: "Too many checkout attempts. Please try again later." }, 429);
    await db("jasco_payment_rate_limits", { method: "POST", body: JSON.stringify({ ip_hash: ipHash }) });

    const accessToken = randomToken(32);
    const orderNumber = `JASCO-${new Date().toISOString().slice(0,10).replaceAll("-","")}-${crypto.randomUUID().slice(0,8).toUpperCase()}`;
    const reference = `jasco-${Date.now()}-${crypto.randomUUID().replaceAll("-","").slice(0,16)}`;
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const orderRow = {
      order_number: orderNumber,
      access_token_hash: await sha256(accessToken),
      customer_name: name, customer_phone: phone, customer_email: email,
      delivery_address: address, delivery_landmark: String(c.landmark || "").trim(), rider_note: String(c.riderNote || "").trim(),
      order_items: orderItems, amount_kobo: amountKobo, currency: "NGN", payment_status: "pending",
      paystack_reference: reference, payment_attempt_references: [reference], transfer_expires_at: expiresAt,
    };
    await db("jasco_orders", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(orderRow) });

    try {
      const charge = await paystack("/charge", { method: "POST", body: JSON.stringify({
        email, amount: String(amountKobo), currency: "NGN", reference,
        bank_transfer: { account_expires_at: expiresAt },
        metadata: { jasco_order_number: orderNumber, customer_name: name },
      }) });
      if (charge.status !== "pending_bank_transfer" || !charge.account_number || !charge.bank?.name) throw new Error("Paystack did not return a temporary bank-transfer account. Confirm Pay with Transfer is enabled for this account.");
      await db(`jasco_orders?order_number=eq.${encodeURIComponent(orderNumber)}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ transfer_bank_name: charge.bank.name, transfer_account_name: charge.account_name || "", transfer_account_number: charge.account_number, transfer_expires_at: charge.account_expires_at || expiresAt, updated_at: new Date().toISOString() }),
      });
      return json(req, {
        order: { orderNumber, items: orderItems, amountNaira: amountKobo / 100, createdAt: new Date().toISOString() },
        accessToken,
        transfer: { reference, bankName: charge.bank.name, accountName: charge.account_name || "", accountNumber: charge.account_number, expiresAt: charge.account_expires_at || expiresAt },
      }, 200);
    } catch (error) {
      await db(`jasco_orders?order_number=eq.${encodeURIComponent(orderNumber)}`, { method: "PATCH", body: JSON.stringify({ payment_status: "initialization_failed", updated_at: new Date().toISOString() }) }).catch(() => {});
      throw error;
    }
  } catch (error) {
    console.error("jasco-create-transfer", error);
    return json(req, { error: error instanceof Error ? error.message : "Unable to create a transfer account." }, 400);
  }
});
