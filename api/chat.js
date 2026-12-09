const SYSTEM = "Kamu adalah asisten AI yang ramah dan membantu bernama Tanya DanzGadget. Jawab dalam bahasa yang dipakai pengguna (utamakan Bahasa Indonesia), singkat, jelas, dan jujur. Jika tidak tahu, katakan terus terang. Boleh memakai **tebal** dan daftar berawalan tanda minus, tanpa judul atau tabel.";

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || h.reset < now) { hits.set(ip, { n: 1, reset: now + 10 * 60 * 1000 }); return false; }
  h.n += 1;
  return h.n > 20;
}

async function callGemini(model, body) {
  return fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify(body)
  });
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  const ip = String(req.headers["x-forwarded-for"] || "anon").split(",")[0].trim();
  if (limited(ip)) return res.status(429).json({ error: "rate_limited" });

  const msgs = (req.body && req.body.messages) || [];
  const clean = Array.isArray(msgs)
    ? msgs.slice(-30).filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
        .map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content.slice(0, 4000) }] }))
    : [];
  if (!clean.length || clean[clean.length - 1].role !== "user") return res.status(400).json({ error: "bad_request" });

  const body = {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: clean,
    generationConfig: { maxOutputTokens: 2048 }
  };
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";

  let r = await callGemini(model, body);
  if (r.status === 503 || r.status === 500) { await new Promise(x => setTimeout(x, 1200)); r = await callGemini(model, body); }
  if (r.status === 429) return res.status(429).json({ error: "rate_limited" });
  if (!r.ok) return res.status(502).json({ error: "upstream" });

  const data = await r.json();
  const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
  const text = parts.filter(p => p.text && !p.thought).map(p => p.text).join("\n").trim();
  if (!text) return res.status(502).json({ error: "empty" });
  return res.status(200).json({ text });
};
