const SYSTEM = "Kamu adalah asisten AI yang ramah dan membantu bernama Tanya DanzGadget. Jawab dalam bahasa yang dipakai pengguna (utamakan Bahasa Indonesia), singkat, jelas, dan jujur. Jika tidak tahu, katakan terus terang. Boleh memakai **tebal** dan daftar berawalan tanda minus, tanpa judul atau tabel.";

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || h.reset < now) { hits.set(ip, { n: 1, reset: now + 10 * 60 * 1000 }); return false; }
  h.n += 1;
  return h.n > 20;
}

const out = (code, obj) => ({ statusCode: code, headers: { "content-type": "application/json" }, body: JSON.stringify(obj) });

async function callGemini(model, body) {
  return fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify(body)
  });
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return out(405, { error: "method" });
  const ip = String(event.headers["x-nf-client-connection-ip"] || event.headers["x-forwarded-for"] || "anon").split(",")[0].trim();
  if (limited(ip)) return out(429, { error: "rate_limited" });

  let data = {};
  try { data = JSON.parse(event.body || "{}"); } catch (e) {}
  const msgs = data.messages || [];
  const clean = Array.isArray(msgs)
    ? msgs.slice(-30).filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
        .map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content.slice(0, 4000) }] }))
    : [];
  if (!clean.length || clean[clean.length - 1].role !== "user") return out(400, { error: "bad_request" });

  const body = {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: clean,
    generationConfig: { maxOutputTokens: 2048 }
  };
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";

  let r = await callGemini(model, body);
  if (r.status === 503 || r.status === 500) { await new Promise(x => setTimeout(x, 1200)); r = await callGemini(model, body); }
  if (r.status === 429) return out(429, { error: "rate_limited" });
  if (!r.ok) return out(502, { error: "upstream" });

  const j = await r.json();
  const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
  const text = parts.filter(p => p.text && !p.thought).map(p => p.text).join("\n").trim();
  if (!text) return out(502, { error: "empty" });
  return out(200, { text });
};
