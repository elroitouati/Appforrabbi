import { fetch } from "expo/fetch";
import { File } from "expo-file-system";
import { supabase, SUPABASE_KEY, SUPABASE_URL, type Copy, type Platform } from "./supabase";

/** Error with a Hebrew message that can be shown to the user as-is. */
export class AppError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

async function token(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const t = data.session?.access_token;
  if (!t) throw new AppError("unauthorized", "צריך להתחבר מחדש");
  return t;
}

/** Calls one of our edge functions (vu-ai / vu-buffer / vu-youtube). */
export async function fn<T>(
  name: "vu-ai" | "vu-buffer" | "vu-youtube",
  action: string | null,
  body?: unknown,
  raw?: { bytes: Uint8Array<ArrayBuffer>; query: Record<string, string> },
): Promise<T> {
  const q = new URLSearchParams({ ...(action ? { action } : {}), ...(raw?.query ?? {}) });
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}?${q}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await token()}`,
      apikey: SUPABASE_KEY,
      "Content-Type": raw ? "application/octet-stream" : "application/json",
    },
    body: raw ? raw.bytes : JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AppError(data.error ?? "error", data.message ?? `שגיאה (${res.status})`);
  return data as T;
}

export const writeCopy = (topic: string, fileName: string) =>
  fn<Copy>("vu-ai", null, { topic, fileName });

export type Connections = { yt: boolean; ig: boolean; tt: boolean };
export async function connections(): Promise<Connections> {
  const [y, b] = await Promise.all([
    fn<{ connected: boolean }>("vu-youtube", "status").catch(() => ({ connected: false })),
    fn<{ connected: boolean; ig: boolean; tt: boolean }>("vu-buffer", "status")
      .catch(() => ({ connected: false, ig: false, tt: false })),
  ]);
  return { yt: y.connected, ig: b.connected && b.ig, tt: b.connected && b.tt };
}

// 4 MiB: a multiple of 256 KiB as YouTube requires, and small enough for an edge function request.
const CHUNK = 4 * 1024 * 1024;

export type PickedFile = { uri: string; name: string; size: number; mime: string };
type Progress = (fraction: number) => void;

async function* chunks(file: PickedFile) {
  const handle = new File(file.uri).open();
  try {
    let offset = 0;
    while (offset < file.size) {
      handle.offset = offset;
      const bytes = await handle.readBytes(Math.min(CHUNK, file.size - offset));
      if (!bytes.length) break;
      yield { offset, bytes };
      offset += bytes.length;
    }
  } finally {
    handle.close();
  }
}

/** Uploads the original file to YouTube; returns the YouTube video id. */
export async function uploadYouTube(
  file: PickedFile, title: string, description: string, publishAt: string | null, onProgress: Progress,
): Promise<string> {
  const { uploadUrl } = await fn<{ uploadUrl: string }>("vu-youtube", "start", {
    size: file.size, mime: file.mime, title, description, publishAt,
  });
  for await (const { offset, bytes } of chunks(file)) {
    const end = offset + bytes.length - 1;
    const res = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": file.mime,
        "Content-Range": `bytes ${offset}-${end}/${file.size}`,
      },
      body: bytes,
    });
    onProgress((end + 1) / file.size);
    if (res.status === 308) continue; // chunk accepted, more to send
    if (res.status === 200 || res.status === 201) {
      const v = await res.json();
      return v.id as string;
    }
    throw new AppError("upload_failed", `ההעלאה ליוטיוב נכשלה (${res.status})`);
  }
  throw new AppError("upload_failed", "ההעלאה ליוטיוב לא הסתיימה");
}

/** Uploads the original file to Buffer once; returns the Buffer asset id (used for IG and TikTok). */
export async function uploadBuffer(file: PickedFile, onProgress: Progress): Promise<string> {
  const { upload } = await fn<{ upload: string }>("vu-buffer", "create", { size: file.size, fileName: file.name });
  for await (const { offset, bytes } of chunks(file)) {
    const r = await fn<{ offset: number; asset: { id: string } | null }>("vu-buffer", "chunk", undefined, {
      bytes, query: { upload, offset: String(offset) },
    });
    onProgress((offset + bytes.length) / file.size);
    if (r.asset) return r.asset.id;
  }
  throw new AppError("upload_failed", "Buffer לא אישר את הקובץ");
}

export const bufferPost = (platform: Exclude<Platform, "yt">, assetId: string, text: string, dueAt: string | null) =>
  fn<{ postId: string; status: string }>("vu-buffer", "post", { platform, assetId, text, dueAt });

export const syncYouTube = (ids: string[]) =>
  fn<{ videos: Record<string, { uploadStatus?: string; privacyStatus?: string; publishAt?: string; failureReason?: string; rejectionReason?: string }> }>(
    "vu-youtube", "sync", { ids });

export const syncBuffer = (postIds: string[]) =>
  fn<{ posts: Record<string, { status: string; sentAt?: string; error?: { message: string } | null }> }>(
    "vu-buffer", "sync", { postIds });
