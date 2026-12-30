const SUPABASE_URL = "https://pcaxavjgygtlvtgabatt.supabase.co";
const SUPABASE_KEY = "sb_publishable_1N8w8KVUhzF4nn0thHBxgw_8rkSsoZP";
const clean = v => String(v || "").trim();

async function github(path, options = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${clean(process.env.GITHUB_TOKEN)}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json"
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "GitHub error");
  return data;
}

async function verifyOwner(req) {
  const token = clean(req.headers.authorization).replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Login first");

  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` }
  });
  const user = await userRes.json();
  if (!userRes.ok || !user.id) throw new Error("Invalid login");

  const profileRes = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=is_owner,full_name,username`,
    { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } }
  );
  const profiles = await profileRes.json();
  if (!profiles[0]?.is_owner) throw new Error("Owner only");
  return profiles[0];
}

function wantsCodeChange(text) {
  return /\b(change|make|add|remove|delete|fix|update|rewrite|design|color|colour|pink|button|title|announcement|premium|layout|page|screen|feature|wallet|hotspot|data|airtime|dashboard|login|pin|share|icon|text|word|background|dark|light|gold|bigger|smaller|move|hide|show)\b/i.test(text);
}

async function askGemini(instruction, html, ownerName) {
  const apiKey = clean(process.env.GEMINI_API_KEY);
  if (!apiKey) throw new Error("GEMINI_API_KEY never enter Vercel yet");

  const prompt = html ? `
You are MY~GEE, private AI assistant inside THXNET.
Owner: ${ownerName || "my gee"}.
Speak warm Nigerian Pidgin mixed with clear English. Be smart, friendly, reasonable.
Owner wants app correction. Create precise edits for index.html.
Each edit find must be copied EXACTLY from index.html and appear only once.
Never remove Supabase login, profiles, is_owner protection, MY~GEE panel, PIN or /api/mygee.
If unclear, ask one short question and edits=[].
If edit ready, explain and tell owner tap Approve & Deploy.
Return ONLY JSON: {"reply":"...","edits":[{"find":"exact old","replace":"exact new"}]}

Owner message: ${instruction}

index.html:
${html}
` : `
You are MY~GEE, private AI assistant and close gee inside THXNET.
Owner: ${ownerName || "my gee"}.
Speak warm Nigerian Pidgin mixed with clear English.
Be friendly, smart, reasonable, funny small. Chat naturally, answer questions, brainstorm THXNET business.
No code change needed.
Return ONLY JSON: {"reply":"your natural reply","edits":[]}

Owner message: ${instruction}
`;

  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" +
    encodeURIComponent(apiKey);

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.5,
        maxOutputTokens: html ? 8192 : 1024,
        responseMimeType: "application/json"
      }
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message || "Gemini no respond");

  const text = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("");
  if (!text) throw new Error("MY~GEE brain empty, try again");

  try { return JSON.parse(text); }
  catch { return { reply: text, edits: [] }; }
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  try {
    const profile = await verifyOwner(req);
    const owner = clean(process.env.GITHUB_OWNER);
    const repo = clean(process.env.GITHUB_REPO);

    if (req.body?.action === "approve") {
      await github(`/repos/${owner}/${repo}/pulls/${req.body.prNumber}/merge`, {
        method: "PUT",
        body: JSON.stringify({ merge_method: "squash" })
      });
      return res.json({ reply: "Approved and merged 🚀 Vercel dey deploy am now." });
    }

    const instruction = clean(req.body?.instruction);
    if (!instruction) throw new Error("Type something first");

    let oldHtml = "";
    if (wantsCodeChange(instruction)) {
      const file = await github(`/repos/${owner}/${repo}/contents/index.html?ref=main`);
      oldHtml = Buffer.from(file.content, "base64").toString("utf8");
    }

    const ai = await askGemini(
      instruction,
      oldHtml,
      profile.full_name || profile.username
    );

    const edits = Array.isArray(ai.edits) ? ai.edits : [];
    if (!oldHtml || !edits.length) {
      return res.json({ reply: ai.reply || "I dey here my gee 💗" });
    }

    let newHtml = oldHtml;
    for (const edit of edits) {
      if (!edit.find || typeof edit.replace !== "string") continue;
      if (newHtml.split(edit.find).length - 1 !== 1) {
        return res.json({
          reply: "I reason am, but I no wan break app. Tell me exact place make I change safely."
        });
      }
      newHtml = newHtml.replace(edit.find, edit.replace);
    }

    if (
      newHtml.length < 5000 ||
      !newHtml.includes("pcaxavjgygtlvtgabatt") ||
      !newHtml.includes("is_owner") ||
      !newHtml.includes("/api/mygee")
    ) {
      return res.json({ reply: "I stop that edit because e fit break login or owner protection." });
    }

    const branch = `mygee-${Date.now()}`;
    const main = await github(`/repos/${owner}/${repo}/git/ref/heads/main`);

    await github(`/repos/${owner}/${repo}/git/refs`, {
      method: "POST",
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: main.object.sha })
    });

    const branchFile = await github(
      `/repos/${owner}/${repo}/contents/index.html?ref=${branch}`
    );

    await github(`/repos/${owner}/${repo}/contents/index.html`, {
      method: "PUT",
      body: JSON.stringify({
        message: `MY~GEE: ${instruction.slice(0, 80)}`,
        content: Buffer.from(newHtml).toString("base64"),
        sha: branchFile.sha,
        branch
      })
    });

    const pr = await github(`/repos/${owner}/${repo}/pulls`, {
      method: "POST",
      body: JSON.stringify({
        title: `MY~GEE: ${instruction.slice(0, 80)}`,
        head: branch,
        base: "main",
        body: instruction
      })
    });

    return res.json({ reply: ai.reply, prNumber: pr.number, prUrl: pr.html_url });
  } catch (e) {
    console.error(e);
    return res.status(400).json({ error: e.message || "MY~GEE failed" });
  }
}
