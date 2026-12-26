import { assertOrigin, cors, isOptions, json } from "../_shared/common.ts";

const KEY = Deno.env.get("GEMINI_API_KEY") || "";
const MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest";
const RULES = "You are JASCO's customer support assistant for an online marketplace in Kano, Nigeria. Reply briefly and politely. You cannot see orders or payments, so never claim a payment, order or delivery status, price or refund. For those, or if unsure, ask the customer to tap WhatsApp (+2347041841671). Never ask for passwords, PINs or card details.";

Deno.serve(async (req) => {
  if (isOptions(req)) return new Response("ok", { headers: cors(req) });
  try {
    assertOrigin(req);
    if (req.method !== "POST" || !KEY) return json(req, { message: "Chat is not configured." }, 503);
    const body = await req.json();
    const contents = (Array.isArray(body.messages) ? body.messages : []).slice(-10).map((m: any) => ({
      role: m.role === "model" ? "model" : "user",
      parts: [{ text: String(m.text || "").slice(0, 800) }],
    }));
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: RULES }] }, contents, generationConfig: { maxOutputTokens: 1000 } }),
    });
    if (!r.ok) return json(req, { message: "Chat is busy." }, 502);
    const d = await r.json();
    const reply = (d.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || "").join("").trim();
    return json(req, { reply });
  } catch {
    return json(req, { message: "Request failed." }, 400);
  }
});
