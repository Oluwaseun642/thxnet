const SUPABASE_URL = "https://pcaxavjgygtlvtgabatt.supabase.co";
const SUPABASE_KEY = "sb_publishable_1N8w8KVUhzF4nn0thHBxgw_8rkSsoZP";
const clean = v => String(v || "").trim();
let cache = { time: 0, files: null };

async function github(path, options = {}) {
  const r = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${clean(process.env.GITHUB_TOKEN)}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json"
    }
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || "GitHub error");
  return d;
}

async function verifyOwner(req) {
  const token = clean(req.headers.authorization).replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Login first my gee");
  const ur = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` }
  });
  const user = await ur.json();
  if (!ur.ok || !user.id) throw new Error("Invalid login");
  const pr = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=is_owner,full_name,username`,
    { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } }
  );
  const profiles = await pr.json();
  if (!profiles[0]?.is_owner) throw new Error("Owner only");
  return profiles[0];
}

const wantsEdit = t =>
  /\b(change|add|remove|delete|fix|update|rewrite|move|hide|show|bigger|smaller|deploy)\b/i.test(t);

const needsCode = t =>
  wantsEdit(t) ||
  /\b(button|color|colour|pink|gold|background|layout|code|index\.html|mygee\.js|function|file|error|bug|vercel|github|login page|floating)\b/i.test(t);

const wantsImage = t =>
  /\b(generate|create|draw|make|design)\b/i.test(t) &&
  /\b(image|picture|photo|poster|flyer|logo|banner)\b/i.test(t);

async function readFiles(owner, repo) {
  if (cache.files && Date.now() - cache.time < 300000) return cache.files;
  const files = {};
  for (const path of ["index.html", "api/mygee.js"]) {
    const f = await github(`/repos/${owner}/${repo}/contents/${path}?ref=main`);
    files[path] = Buffer.from(f.content, "base64").toString("utf8");
  }
  cache = { time: Date.now(), files };
  return files;
}

function promptFor(instruction, files, name) {
  return `
Normal chat maximum 3 short sentences. Greeting maximum 2 sentences. No long lecture unless owner ask explain. Ask only one next question.
You are MY~GEE, private close-gee AI inside THXNET. Owner: ${name || "my gee"}.
Speak warm Nigerian Pidgin mixed with clear English. Friendly, smart, funny small.
THXNET purpose: hotspot internet, data, airtime, wallet and digital services ecosystem.
${files ? `
Read the actual code below. Answer code questions from am, no guess.
If owner wants edit, return reply and edits.
file fit be index.html or api/mygee.js. find must appear exactly once.
Floating MY~GEE must work on login page and after login, but only owner fit use am.
Never remove Supabase, login, profiles, is_owner, verifyOwner, PIN, /api/mygee, GEMINI_API_KEY, GITHUB_TOKEN.
If no edit, edits=[].
===== index.html =====
${files["index.html"]}
===== api/mygee.js =====
${files["api/mygee.js"]}
` : "Reply natural and sharp. No JSON."}
Owner: ${instruction}`;
}

async function gemini(model, prompt, timeout = 25000) {
  const key = clean(process.env.GEMINI_API_KEY);
  if (!key) throw new Error("GEMINI_API_KEY never enter Vercel");
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), timeout);
  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST", signal: c.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.5, maxOutputTokens: 8192,
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                reply: { type: "STRING" },
                edits: {
                  type: "ARRAY",
                  items: {
                    type: "OBJECT",
                    properties: {
                      file: { type: "STRING" },
                      find: { type: "STRING" },
                      replace: { type: "STRING" }
                    },
                    required: ["file", "find", "replace"]
                  }
                }
              },
              required: ["reply", "edits"]
            }
          }
        })
      }
    );
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error?.message || "Gemini busy");
    const text = d.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("");
    if (!text) throw new Error("Empty reply");
    return text;
  } finally { clearTimeout(timer); }
}

async function raceGemini(prompt) {
  const models = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
  try {
    return await Promise.any(models.map(m => gemini(m, prompt)));
  } catch {
    throw new Error("MY~GEE brain busy small, try again in 1 minute");
  }
}

function parseAI(text) {
  const cleaned = String(text || "")
    .replace(/^```json\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  try { return JSON.parse(cleaned); } catch {}
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch {}
  }
  return { reply: "I read code, but my edit reply no clean. Send the instruction again make I retry am safely.", edits: [] };
}

async function streamChat(res, instruction, name) {
  const key = clean(process.env.GEMINI_API_KEY);
  if (!key) throw new Error("GEMINI_API_KEY never enter Vercel");
  const prompt = promptFor(instruction, null, name);
  const models = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.8-flash"];

  for (const model of models) {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.5, maxOutputTokens: 220 }
        })
      }
    );
    if (!r.ok || !r.body) continue;

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive"
    });

    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        try {
          const d = JSON.parse(line.slice(5));
          const text = d.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("");
          if (text) res.write(`data: ${JSON.stringify({ text })}\n\n`);
        } catch {}
      }
    }
    res.write("data: [DONE]\n\n");
    return res.end();
  }
  throw new Error("MY~GEE brain busy small, try again in 1 minute");
}

async function makeImage(instruction) {
  const key = clean(process.env.GEMINI_API_KEY);
  for (const model of ["gemini-3.1-flash-image", "gemini-2.5-flash-image"]) {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: instruction }] }],
          generationConfig: { responseModalities: ["TEXT", "IMAGE"] }
        })
      }
    );
    const d = await r.json().catch(() => ({}));
    const parts = d.candidates?.[0]?.content?.parts || [];
    const img = parts.find(p => p.inlineData?.data);
    if (r.ok && img) {
      return {
        reply: parts.map(p => p.text || "").join("") || "Image ready my gee 🎨",
        image: `data:${img.inlineData.mimeType || "image/png"};base64,${img.inlineData.data}`
      };
    }
  }
  throw new Error("Image brain busy or Gemini plan never allow image yet");
}

function valid(files) {
  return files["index.html"].length > 5000 &&
    files["index.html"].includes("pcaxavjgygtlvtgabatt") &&
    files["index.html"].includes("is_owner") &&
    files["index.html"].includes("/api/mygee") &&
    files["api/mygee.js"].includes("verifyOwner") &&
    files["api/mygee.js"].includes("GEMINI_API_KEY") &&
    files["api/mygee.js"].includes("export default async function handler");
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  try {
    const profile = await verifyOwner(req);
    const owner = clean(process.env.GITHUB_OWNER);
    const repo = clean(process.env.GITHUB_REPO);
    const name = profile.full_name || profile.username;

    if (req.body?.action === "approve") {
      await github(`/repos/${owner}/${repo}/pulls/${req.body.prNumber}/merge`, {
        method: "PUT", body: JSON.stringify({ merge_method: "squash" })
      });
      cache = { time: 0, files: null };
      return res.json({ reply: "Approved and merged 🚀 Vercel dey deploy am now." });
    }
    if (req.body?.action === "deployStatus") {
      const pr = await github(`/repos/${owner}/${repo}/pulls/${req.body.prNumber}`);
      if (!pr.merged) return res.json({ status: "pending" });
      const commits = await github(`/repos/${owner}/${repo}/commits/${pr.merge_commit_sha}/status`);
      const state = commits.state;
      if (state === "success") return res.json({ status: "success" });
      if (state === "failure" || state === "error") return res.json({ status: "failed" });
      return res.json({ status: "pending" });
    }

    const instruction = clean(req.body?.instruction);
    if (!instruction) throw new Error("Type something first");

    if (/main purpose of thxnet|wetin be thxnet|what is thxnet/i.test(instruction)) {
      return res.json({ reply: "THXNET na hotspot internet, data, airtime, wallet and digital services ecosystem my gee 💗" });
    }

    if (wantsImage(instruction) && !wantsEdit(instruction)) {
      return res.json(await makeImage(instruction));
    }

    if (!needsCode(instruction)) {
      return streamChat(res, instruction, name);
    }

    const files = await readFiles(owner, repo);
    const text = await raceGemini(promptFor(instruction, files, name));
    const ai = parseAI(text);
    if (!ai.edits?.length) return res.json({ reply: ai.reply });

    const newFiles = { ...files };
    const changed = new Set();
    for (const e of ai.edits) {
      const path = e.file === "api/mygee.js" ? "api/mygee.js" : "index.html";
      if (!e.find || typeof e.replace !== "string") continue;
      if (newFiles[path].split(e.find).length - 1 !== 1) {
        return res.json({ reply: "I read code, but one edit no match exactly. Tell me exact place make I change am safely." });
      }
      newFiles[path] = newFiles[path].replace(e.find, e.replace);
      changed.add(path);
    }
    if (!changed.size || !valid(newFiles)) {
      return res.json({ reply: "I stop that edit because e fit break login or owner protection." });
    }

    const branch = `mygee-${Date.now()}`;
    const main = await github(`/repos/${owner}/${repo}/git/ref/heads/main`);
    await github(`/repos/${owner}/${repo}/git/refs`, {
      method: "POST",
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: main.object.sha })
    });

    for (const path of changed) {
      const bf = await github(`/repos/${owner}/${repo}/contents/${path}?ref=${branch}`);
      await github(`/repos/${owner}/${repo}/contents/${path}`, {
        method: "PUT",
        body: JSON.stringify({
          message: `MY~GEE: ${instruction.slice(0, 80)}`,
          content: Buffer.from(newFiles[path]).toString("base64"),
          sha: bf.sha, branch
        })
      });
    }

    const pr = await github(`/repos/${owner}/${repo}/pulls`, {
      method: "POST",
      body: JSON.stringify({
        title: `MY~GEE: ${instruction.slice(0, 80)}`,
        head: branch, base: "main", body: instruction
      })
    });
    return res.json({ reply: ai.reply, prNumber: pr.number, prUrl: pr.html_url });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) return res.status(400).json({ error: e.message || "MY~GEE failed" });
    res.end();
  }
}
