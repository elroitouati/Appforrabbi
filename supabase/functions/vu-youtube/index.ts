// YouTube direct. The server opens a resumable upload session with the channel's
// refresh token and hands the session URL to the phone, which then sends the original
// file straight to YouTube. The session URL is single-use and expires in about a week.
import { cors, env, fail, json, requireMember } from "../_shared/auth.ts";

async function accessToken(): Promise<string | null> {
  const id = env("YT_CLIENT_ID"), secret = env("YT_CLIENT_SECRET"), refresh = env("YT_REFRESH_TOKEN");
  if (!id || !secret || !refresh) return null;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: refresh, grant_type: "refresh_token" }),
  });
  if (!r.ok) throw new Error(`Google token ${r.status}`);
  return (await r.json()).access_token;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const m = await requireMember(req);
  if (m instanceof Response) return m;
  const action = new URL(req.url).searchParams.get("action");

  try {
    const token = await accessToken();
    if (action === "status") return json({ connected: !!token });
    if (!token) return fail("not_connected", "יוטיוב עוד לא חובר", 503);

    if (action === "start") {
      const { size, mime, title, description, publishAt } = await req.json();
      const snippet = {
        title: String(title ?? "").slice(0, 100) || "סרטון חדש",
        description: String(description ?? "").slice(0, 5000),
        categoryId: env("YT_CATEGORY_ID") ?? "27", // Education
        defaultLanguage: "he",
        defaultAudioLanguage: "he",
      };
      // A scheduled video must be uploaded as private with publishAt; YouTube flips it public.
      const status: Record<string, unknown> = publishAt
        ? { privacyStatus: "private", publishAt: new Date(publishAt).toISOString(), selfDeclaredMadeForKids: false }
        : { privacyStatus: "public", selfDeclaredMadeForKids: false };
      const r = await fetch(
        "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Length": String(size),
            "X-Upload-Content-Type": String(mime || "video/*"),
          },
          body: JSON.stringify({ snippet, status }),
        },
      );
      const uploadUrl = r.headers.get("Location");
      if (!r.ok || !uploadUrl) {
        const t = await r.text();
        return fail("upload_failed", `יוטיוב סירב לפתוח העלאה (${r.status}) ${t.slice(0, 200)}`, 502);
      }
      return json({ uploadUrl });
    }

    if (action === "sync") {
      const { ids } = await req.json();
      const list: string[] = (ids ?? []).slice(0, 50);
      if (!list.length) return json({ videos: {} });
      const r = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=status&id=${list.map(encodeURIComponent).join(",")}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!r.ok) return fail("sync_failed", `יוטיוב לא החזיר סטטוס (${r.status})`, 502);
      const body = await r.json();
      const videos: Record<string, unknown> = {};
      for (const v of body.items ?? []) videos[v.id] = v.status;
      return json({ videos });
    }

    return fail("bad_request", "פעולה לא מוכרת");
  } catch (e) {
    return fail("youtube_error", `שגיאה מיוטיוב: ${e instanceof Error ? e.message : e}`, 502);
  }
});
