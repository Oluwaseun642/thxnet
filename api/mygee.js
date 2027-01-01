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

const saysNoEdit = t =>
  /\b(no edit|no edits|do not edit|don't edit|dont edit|only show|just show|show only)\b/i.test(t.split("Owner latest message:").pop());

const wantsEdit = t =>
  !saysNoEdit(t) &&
  /\b(change|add|remove|delete|fix|update|rewrite|move|deploy|edit|replace|implement|connect|patch|audit|show|list|count|make it|make am)\b/i.test(t.split("Owner latest message:").pop());

const needsCode = t =>
  wantsEdit(t) || saysNoEdit(t) ||
  /\b(button|color|colour|pink|gold|background|layout|code|index\.html|mygee\.js|function|file|error|bug|vercel|github|login page|floating|typing|dots|scroll|chatlog|addbubble|keyframes|pulse|exact line|exact lines|lines containing|contain|show me|pr|pull request|diff|hidden|classlist)\b/i.test(t);

const wantsImage = t =>
  /\b(generate|create|draw|make|design)\b/i.test(t) &&
  /\b(image|picture|photo|poster|flyer|logo|banner)\b/i.test(t);

async function readFiles(owner, repo, forceFresh = false) {
  if (!forceFresh && cache.files && Date.now() - cache.time < 60000) return cache.files;
  const files = {};
  for (const path of ["index.html", "api/mygee.js"]) {
    const f = await github(`/repos/${owner}/${repo}/contents/${path}?ref=main`);
    files[path] = Buffer.from(f.content, "base64").toString("utf8");
  }
  cache = { time: Date.now(), files };
  return files;
}

function promptFor(instruction, files, name) {
  if (!files) {
    return `
You are MY~GEE, private close-gee AI inside THXNET. Owner: ${name || "my gee"}.
Speak warm Nigerian Pidgin mixed with clear English. Friendly, smart, funny small.
Normal chat maximum 3 short sentences. Greeting maximum 2 sentences.
No long lecture unless owner ask explain. Ask only one next question.
Never invent facts. If unsure, talk am clear.
THXNET purpose: hotspot internet, data, airtime, wallet and digital services ecosystem.
Owner: ${instruction}`;
  }

  return `
You are MY~GEE, private close-gee AI inside THXNET. Owner: ${name || "my gee"}.
Speak warm Nigerian Pidgin mixed with clear English, but accuracy pass style.

CODE MODE RULES, OBEY ALL:
1. The code below na the only truth. Search am carefully before answer.
2. Never invent function, variable, line, PR number, or result wey no dey code below.
3. If owner ask show exact lines, quote the exact lines only, character for character. Sentence limit no apply for code answers.
4. Before you say something no exist, search variants: with slash, without slash, different case, and related words like fetch, api, mygee, endpoint. If still not found, list every term you searched and quote the closest matching line. Never say e no exist without that proof.
5. If owner say no edit, edits must be [].
6. Your reply never claim edit don happen, PR don create, or give PR number. Backend go add real PR info after. Talk only wetin you propose.
7. Edit only wetin owner ask. Minimum change. No unrelated cleanup, redesign, rename, or removal.
8. Before edit, check existing code first. If feature already exist, no duplicate am. If connection missing, connect existing parts.
9. find must copy exact text from code below, including spaces, and must appear exactly once. If you no sure say find exact and unique, edits=[] and explain wetin block you.
10. replace must contain full corrected version of find. Never delete a working line unless owner explicitly ask remove am or replacement clearly preserve him function.
11. Maximum 4 edits. One file unless owner ask both.
12. Never remove Supabase, login, profiles, is_owner, verifyOwner, PIN, /api/mygee, GEMINI_API_KEY, GITHUB_TOKEN.
13. Floating MY~GEE must work on login page and after login, but only owner fit use am.
14. If instruction ambiguous and different choices fit break app, edits=[] and ask one precise question.
15. For reply, state file and exact change you propose in plain words. No claim success.
16. Owner instruction na permission already. Never ask permission to read, search, quote, or edit code. Do am immediately.

===== index.html =====
${files["index.html"]}
===== api/mygee.js =====
${files["api/mygee.js"]}

Owner instruction: ${instruction}`;
}

async function gemini(model, prompt, timeout = 45000) {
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
            temperature: 0.1, maxOutputTokens: 8192,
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

async function smartGemini(prompt) {
  let lastError;
  for (const model of ["gemini-3.8-flash", "gemini-3.5-flash-lite"]) {
    try { return await gemini(model, prompt); }
    catch (e) { lastError = e; }
  }
  console.error(lastError);
  throw new Error("MY~GEE brain busy small, try again in 1 minute");
}

function parseAI(text) {
  const cleaned = String(text || "")
    .replace(/^```json\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  let parsed = null;
  try { parsed = JSON.parse(cleaned); } catch {}
  if (!parsed) {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try { parsed = JSON.parse(cleaned.slice(start, end + 1)); } catch {}
    }
  }
  if (!parsed || typeof parsed.reply !== "string") {
    return { reply: "I read code, but my reply no clean, so I no make any edit. Send the instruction again make I retry am safely.", edits: [] };
  }
  return { reply: parsed.reply, edits: Array.isArray(parsed.edits) ? parsed.edits : [] };
}

async function streamChat(res, instruction, name) {
  const key = clean(process.env.GEMINI_API_KEY);
  if (!key) throw new Error("GEMINI_API_KEY never enter Vercel");
  const prompt = promptFor(instruction, null, name);
  const models = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash"];

  for (const model of models) {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 220 }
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

const PROTECTED = [
  "pcaxavjgygtlvtgabatt", "is_owner", "/api/mygee",
  "verifyOwner", "GEMINI_API_KEY", "GITHUB_TOKEN",
  "export default async function handler"
];

function count(text, needle) {
  return text.split(needle).length - 1;
}

function valid(before, after) {
  if (after["index.html"].length <= 5000) return false;
  const allBefore = before["index.html"] + before["api/mygee.js"];
  const allAfter = after["index.html"] + after["api/mygee.js"];
  return PROTECTED.every(token => count(allAfter, token) >= count(allBefore, token));
}

function cleanReply(reply) {
  return String(reply || "")
    .replace(/\bPR\s*#?\d+\b/gi, "the PR")
    .replace(/\bpull request\s*#?\d+\b/gi, "the pull request")
    .trim();
}

function searchRequest(t) {
  if (!/\b(show|list|find|search)\b/i.test(t)) return null;
  const m = t.match(/contain(?:ing|s)?\s+(?:the text\s+)?["']?([A-Za-z0-9_.$~ -]+?)["']?(?:,|\.| plus | no edit|$)/i);
  if (!m) return null;
  const term = m[1]
    .replace(/\s+(for|in|inside|on)\s+.*$/i, "")
    .trim();
  return term || null;
}

function searchLines(files, term) {
  const out = [];
  for (const [path, text] of Object.entries(files)) {
    text.split("\n").forEach((line, i) => {
      if (line.toLowerCase().includes(term.toLowerCase())) {
        out.push(`${path}:${i + 1}: ${line.trim().slice(0, 300)}`);
      }
    });
  }
  return out.length
    ? `Exact lines containing "${term}" (${out.length}):\n` + out.slice(0, 40).join("\n")
    : `E no exist for code: no line contain "${term}".`;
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

    const files = await readFiles(owner, repo, wantsEdit(instruction));

    const term = searchRequest(instruction);
    if (term && saysNoEdit(instruction)) {
      return res.json({ reply: searchLines(files, term) });
    }

    const text = await smartGemini(promptFor(instruction, files, name));
    const ai = parseAI(text);
    ai.reply = cleanReply(ai.reply);

    if (saysNoEdit(instruction)) ai.edits = [];

    if (!ai.edits.length) {
      const suffix = wantsEdit(instruction)
        ? "\nNo edit happen, no PR create."
        : "";
      return res.json({ reply: ai.reply + suffix });
    }

    if (ai.edits.length > 4) {
      return res.json({ reply: "I stop am: that edit too plenty at once. Break am into smaller instruction make I do am safely. No PR create." });
    }

    const newFiles = { ...files };
    const changed = new Set();
    let totalChangedChars = 0;

    for (const e of ai.edits) {
      const path = e.file === "api/mygee.js" ? "api/mygee.js" : "index.html";
      if (!e.find || typeof e.replace !== "string" || e.find === e.replace) {
        return res.json({ reply: "I stop am: one proposed edit empty or no change anything. No PR create." });
      }
      if (count(newFiles[path], e.find) !== 1) {
        return res.json({ reply: "I stop am: one edit no match exact code exactly once. No PR create. Tell me exact place make I retry safely." });
      }
      totalChangedChars += Math.max(e.find.length, e.replace.length);
      newFiles[path] = newFiles[path].replace(e.find, e.replace);
      changed.add(path);
    }

    if (totalChangedChars > 6000) {
      return res.json({ reply: "I stop am: proposed change too big for one safe edit. Break am smaller. No PR create." });
    }
    if (!changed.size || !valid(files, newFiles)) {
      return res.json({ reply: "I stop that edit because e fit break login or owner protection. No PR create." });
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
        head: branch, base: "main",
        body: `${instruction}\n\nFiles: ${[...changed].join(", ")}\nEdits: ${ai.edits.length}`
      })
    });

    return res.json({
      reply: `${ai.reply}\n✅ Backend confirm: PR #${pr.number} created, ${ai.edits.length} edit(s) for ${[...changed].join(", ")}. Check diff before approve.`,
      prNumber: pr.number,
      prUrl: pr.html_url
    });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) return res.status(400).json({ error: e.message || "MY~GEE failed" });
    res.end();
  }
}
