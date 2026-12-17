// Instagram + TikTok through Buffer. The Buffer API key never leaves the server:
// the phone streams the video to this function in chunks, which forwards each chunk
// unchanged to Buffer's tus upload endpoint (original bytes, no re-encoding here).
import { cors, env, fail, json, requireMember } from "../_shared/auth.ts";

const GQL = "https://api.buffer.com";
const UPLOADS = "https://uploads.buffer.com/uploads";

type Cfg = { key: string; org: string; ig?: string; tt?: string };
function cfg(): Cfg | null {
  const key = env("BUFFER_API_KEY"), org = env("BUFFER_ORG_ID");
  if (!key || !org) return null;
  return { key, org, ig: env("BUFFER_IG_CHANNEL_ID"), tt: env("BUFFER_TT_CHANNEL_ID") };
}

async function gql(c: Cfg, query: string, variables: Record<string, unknown>) {
  const r = await fetch(GQL, {
    method: "POST",
    headers: { Authorization: `Bearer ${c.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.errors) {
    throw new Error(body.errors?.[0]?.message ?? `Buffer ${r.status}`);
  }
  return body.data;
}

const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const m = await requireMember(req);
  if (m instanceof Response) return m;

  const url = new URL(req.url);
  const action = url.searchParams.get("action");
  const c = cfg();

  if (action === "status") {
    return json({ connected: !!c, ig: !!c?.ig, tt: !!c?.tt });
  }
  if (!c) return fail("not_connected", "אינסטגרם וטיקטוק עוד לא חוברו", 503);

  try {
    // 1. Open a tus upload: returns the upload URL the chunks go to.
    if (action === "create") {
      const { size, fileName } = await req.json();
      if (!Number.isFinite(size) || size <= 0) return fail("bad_request", "גודל קובץ לא תקין");
      if (size > 1024 ** 3) return fail("too_large", "הקובץ גדול מ-1GB, ו-Buffer לא מקבל קבצים כאלה");
      const r = await fetch(UPLOADS, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${c.key}`,
          "Tus-Resumable": "1.0.0",
          "Upload-Length": String(size),
          "Upload-Metadata": `filename ${b64(String(fileName || "video.mp4"))},organizationId ${b64(c.org)}`,
        },
      });
      const loc = r.headers.get("Location");
      if (r.status !== 201 || !loc) return fail("upload_failed", `Buffer סירב לפתוח העלאה (${r.status})`, 502);
      return json({ upload: new URL(loc, UPLOADS).toString() });
    }

    // 2. Forward one chunk (raw body) to the tus upload URL.
    if (action === "chunk") {
      const upload = url.searchParams.get("upload") ?? "";
      const offset = url.searchParams.get("offset") ?? "0";
      if (!upload.startsWith(UPLOADS + "/")) return fail("bad_request", "כתובת העלאה לא תקינה");
      const r = await fetch(upload, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${c.key}`,
          "Tus-Resumable": "1.0.0",
          "Upload-Offset": offset,
          "Content-Type": "application/offset+octet-stream",
        },
        body: req.body,
      });
      const next = Number(r.headers.get("Upload-Offset") ?? NaN);
      if (r.status === 200) {
        // Last chunk: Buffer answers with the asset.
        const asset = await r.json().catch(() => null);
        return json({ offset: next, asset: asset ? { id: asset.id, status: asset.status } : null });
      }
      if (r.status === 204) return json({ offset: next, asset: null });
      return fail("upload_failed", `ההעלאה ל-Buffer נכשלה (${r.status})`, 502);
    }

    // 3. Create the scheduled post for one channel.
    if (action === "post") {
      const { platform, assetId, text, dueAt } = await req.json();
      const channelId = platform === "ig" ? c.ig : platform === "tt" ? c.tt : undefined;
      if (!channelId) return fail("not_connected", platform === "ig" ? "אינסטגרם לא מחובר" : "טיקטוק לא מחובר", 503);
      const input: Record<string, unknown> = {
        channelId,
        text: String(text ?? "").slice(0, 2200),
        schedulingType: "automatic",
        mode: dueAt ? "customScheduled" : "shareNow",
        assets: [{ video: { id: assetId } }],
        aiAssisted: true,
        metadata: platform === "ig"
          ? { instagram: { type: "reel", shouldShareToFeed: true } }
          : { tiktok: { isAiGenerated: false } },
      };
      if (dueAt) input.dueAt = new Date(dueAt).toISOString();
      const d = await gql(c, `mutation($input: CreatePostInput!) {
        createPost(input: $input) {
          ... on PostActionSuccess { post { id status dueAt } }
          ... on MutationError { message }
        }
      }`, { input });
      const p = d.createPost;
      if (!p?.post) return fail("post_failed", p?.message ?? "Buffer לא יצר את הפוסט", 502);
      return json({ postId: p.post.id, status: p.post.status, dueAt: p.post.dueAt });
    }

    // 4. Read the current status of posts.
    if (action === "sync") {
      const { postIds } = await req.json();
      const ids: string[] = (postIds ?? []).slice(0, 40);
      const out: Record<string, unknown> = {};
      for (const id of ids) {
        try {
          const d = await gql(c, `query($input: PostInput!) {
            post(input: $input) { id status sentAt dueAt externalLink error { message } }
          }`, { input: { id } });
          out[id] = d.post;
        } catch (e) {
          out[id] = { id, status: "unknown", error: { message: String(e) } };
        }
      }
      return json({ posts: out });
    }

    return fail("bad_request", "פעולה לא מוכרת");
  } catch (e) {
    return fail("buffer_error", `שגיאה מ-Buffer: ${e instanceof Error ? e.message : e}`, 502);
  }
});
