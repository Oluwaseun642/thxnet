const SUPABASE_URL = "https://pcaxavjgygtlvtgabatt.supabase.co";
const SUPABASE_KEY = "sb_publishable_1N8w8KVUhzF4nn0thHBxgw_8rkSsoZP";

async function github(path, options = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json"
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "GitHub error");
  return data;
}

async function verifyOwner(req) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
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

async function askGemini(instruction, html, ownerName) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY never enter Vercel yet");
  }

  const prompt = `
You are MY~GEE, the private AI assistant inside THXNET.
Owner name: ${ownerName || "my gee"}.
Speak warm Nigerian Pidgin mixed with clear English. Be smart, reasonable, funny small, but not too long.
You can chat normally, answer questions, brainstorm business ideas, and help plan THXNET.

If owner asks to change the app design, text, colors, layout, buttons, or features in index.html, create precise code edits.
Each edit "find" must be copied EXACTLY from current index.html and must appear only once.
Each "replace" is the new exact code.
Make small safe edits. Never remove Supabase login, profiles, is_owner owner protection, MY~GEE panel, PIN, or api/mygee connection.
Never expose secrets. Never claim a change is live before owner approves.
If no code change is needed, edits must be [].
If request is unclear, ask one short question and edits [].
If code change is ready, reply should explain wetin you change and tell owner to tap Approve & Deploy.

Return ONLY valid JSON:
{"reply":"your reply","edits":[{"find":"exact old code","replace":"exact new code"}]}

Owner message:
${instruction}

Current index.html:
${html}
`;

  const res = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.45,
          maxOutputTokens: 8192,
          responseMimeType: "application/json"
        }
      })
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message || "Gemini no respond");

  const text = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("");
  if (!text) throw new Error("MY~GEE brain empty, try again");

  try {
    return JSON.parse(text);
  } catch {
    return { reply: text, edits: [] };
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST only" });
  }

  try {
    const ownerProfile = await verifyOwner(req);
    const owner = process.env.GITHUB_OWNER;
    const repo = process.env.GITHUB_REPO;

    if (req.body?.action === "approve") {
      await github(`/repos/${owner}/${repo}/pulls/${req.body.prNumber}/merge`, {
        method: "PUT",
        body: JSON.stringify({ merge_method: "squash" })
      });
      return res.json({
        reply: "Approved and merged 🚀 Vercel dey deploy am now, my gee."
      });
    }

    const instruction = String(req.body?.instruction || "").trim();
    if (!instruction) throw new Error("Type something first");

    const file = await github(`/repos/${owner}/${repo}/contents/index.html?ref=main`);
    const oldHtml = Buffer.from(file.content, "base64").toString("utf8");

    const ai = await askGemini(
      instruction,
      oldHtml,
      ownerProfile.full_name || ownerProfile.username
    );

    const edits = Array.isArray(ai.edits) ? ai.edits : [];
    if (!edits.length) {
      return res.json({ reply: ai.reply || "I dey here my gee 💗" });
    }

    let newHtml = oldHtml;
    for (const edit of edits) {
      if (!edit.find || typeof edit.replace !== "string") continue;
      const count = newHtml.split(edit.find).length - 1;
      if (count !== 1) {
        return res.json({
          reply: "I reason the correction, but I no wan break your app. Tell me the exact place make I change am safely."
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
      return res.json({
        reply: "I stop that edit because e fit break login or owner protection. Make we do am another way."
      });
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

    return res.json({
      reply: ai.reply,
      prNumber: pr.number,
      prUrl: pr.html_url
    });
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
}
