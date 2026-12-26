export const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
const secretKeysRaw = Deno.env.get("JASCO_SUPABASE_SECRET_KEYS") || "";
let modernServiceKey = "";
try { modernServiceKey = JSON.parse(secretKeysRaw)?.default || ""; } catch { /* legacy runtime below */ }
const legacyServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
export const SERVICE_KEY = modernServiceKey || legacyServiceKey;
// Current sb_secret_* keys are API keys, not JWTs. Send them only as `apikey`.
// The legacy service_role key is a JWT and may also be sent as Authorization.
const USE_LEGACY_AUTH_HEADER = !modernServiceKey && !!legacyServiceKey;
export const PAYSTACK_SECRET = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
const RECEIPT_SIGNING_SECRET = Deno.env.get("JASCO_RECEIPT_SIGNING_KEY") || "";
const ALLOWED_ORIGIN = Deno.env.get("JASCO_ALLOWED_ORIGIN") || "";

export function cors(req: Request) {
  const origin = req.headers.get("origin") || "";
  const allowed = ALLOWED_ORIGIN ? origin === ALLOWED_ORIGIN : origin === "";
  return {
    "Access-Control-Allow-Origin": allowed && origin ? origin : (ALLOWED_ORIGIN || "null"),
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-paystack-signature",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export function json(req: Request, data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

export function assertConfigured() {
  if (!SUPABASE_URL || !SERVICE_KEY || !PAYSTACK_SECRET || RECEIPT_SIGNING_SECRET.length < 32) {
    throw new Error("Server payment configuration is incomplete. Check the Supabase and Paystack secrets.");
  }
}

export function assertOrigin(req: Request) {
  const origin = req.headers.get("origin") || "";
  if (ALLOWED_ORIGIN && origin !== ALLOWED_ORIGIN) throw new Error("Origin is not allowed.");
  if (!ALLOWED_ORIGIN && origin) throw new Error("Set JASCO_ALLOWED_ORIGIN before accepting browser payments.");
}

export function isOptions(req: Request) { return req.method === "OPTIONS"; }

export async function db(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers || {});
  headers.set("apikey", SERVICE_KEY);
  if (USE_LEGACY_AUTH_HEADER) headers.set("Authorization", `Bearer ${SERVICE_KEY}`);
  else headers.delete("Authorization");
  headers.set("Content-Type", "application/json");
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers });
  const body = await response.text();
  let parsed: any = null;
  try { parsed = body ? JSON.parse(body) : null; } catch { parsed = body; }
  if (!response.ok) throw new Error(parsed?.message || parsed?.hint || `Database request failed (${response.status}).`);
  return parsed;
}

export async function paystack(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers || {});
  headers.set("Authorization", `Bearer ${PAYSTACK_SECRET}`);
  headers.set("Content-Type", "application/json");
  const response = await fetch(`https://api.paystack.co${path}`, { ...init, headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.status !== true) throw new Error(body.message || `Paystack request failed (${response.status}).`);
  return body.data;
}

export async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomToken(bytes = 32) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (const b of data) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyPaystack(reference: string) {
  return await paystack(`/transaction/verify/${encodeURIComponent(reference)}`, { method: "GET" });
}

export function paystackWebhookSignature(raw: string) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(PAYSTACK_SECRET), { name: "HMAC", hash: "SHA-512" }, false, ["sign"])
    .then((key) => crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)))
    .then((sig) => [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join(""));
}

export async function setPaid(order: any, verified: any, expectedReference = order.paystack_reference) {
  if (verified.status !== "success" || verified.currency !== "NGN" || Number(verified.amount) !== Number(order.amount_kobo) || verified.reference !== expectedReference) {
    throw new Error("Paystack transaction did not match the JASCO order amount, currency, or reference.");
  }
  await db(`jasco_orders?order_number=eq.${encodeURIComponent(order.order_number)}`, {
    method: "PATCH", headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ payment_status: "paid", paid_at: new Date().toISOString(), paid_reference: verified.reference, updated_at: new Date().toISOString() }),
  });
}

async function receiptSignature(orderNumber: string) {
  if (RECEIPT_SIGNING_SECRET.length < 32) throw new Error("JASCO_RECEIPT_SIGNING_KEY must be at least 32 characters.");
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(RECEIPT_SIGNING_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(orderNumber));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// The QR contains an order ID plus a signature, never a bearer secret. A QR-rendering
// provider may see this value, but cannot forge a valid receipt for another order.
export async function makeReceiptCode(orderNumber: string) {
  return `${orderNumber}.${await receiptSignature(orderNumber)}`;
}

export async function verifyReceiptCode(code: string) {
  const match = code.match(/^(JASCO-[0-9]{8}-[A-F0-9]{8})\.([a-f0-9]{64})$/i);
  if (!match) return null;
  const orderNumber = match[1].toUpperCase();
  const expected = await receiptSignature(orderNumber);
  return safeEqual(expected, match[2].toLowerCase()) ? orderNumber : null;
}
