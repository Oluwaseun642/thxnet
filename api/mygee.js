const SUPABASE_URL = "https://pcaxavjgygtlvtgabatt.supabase.co";
const SUPABASE_KEY = "sb_publishable_1N8w8KVUhzF4nn0thHBxgw_8rkSsoZP";

async function github(path, options = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      ...(options.headers || {})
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
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=is_owner`,
    { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } }
  );
  const profiles = await profileRes.json();
  if (!profiles[0]?.is_owner) throw new Error("Owner only");
  return user;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST only" });
  }

  try {
    await verifyOwner(req);
    const instruction = String(req.body?.instruction || "").trim();
    if (!instruction) throw new Error("Type correction first");

    const owner = process.env.GITHUB_OWNER;
    const repo = process.env.GITHUB_REPO;
    const branch = `mygee-${Date.now()}`;

    const main = await github(`/repos/${owner}/${repo}/git/ref/heads/main`);

    await github(`/repos/${owner}/${repo}/git/refs`, {
      method: "POST",
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: main.object.sha })
    });

    const note = `# MY~GEE Correction\n\n${instruction}\n\nCreated: ${new Date().toISOString()}\n`;

    await github(`/repos/${owner}/${repo}/contents/MYGEE_NOTES.md`, {
      method: "PUT",
      body: JSON.stringify({
        message: "MY~GEE correction request",
        content: Buffer.from(note).toString("base64"),
        branch
      })
    });

    const pr = await github(`/repos/${owner}/${repo}/pulls`, {
      method: "POST",
      body: JSON.stringify({
        title: "MY~GEE correction request",
        head: branch,
        base: "main",
        body: instruction
      })
    });

    return res.status(200).json({ ok: true, prUrl: pr.html_url, branch });
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
}
