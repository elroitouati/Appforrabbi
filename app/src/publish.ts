import {
  AppError, bufferPost, syncBuffer, syncYouTube, uploadBuffer, uploadYouTube, type PickedFile,
} from "./api";
import { supabase, type Copy, type Platform, type Target } from "./supabase";

export type Plan = {
  file: PickedFile;
  topic: string;
  copy: Copy;
  platforms: Platform[];
  dueAt: string | null; // ISO, null = now
  service: "up" | "social";
};
export type LiveState = Partial<Record<Platform, { progress: number; status: Target["status"]; error?: string }>>;

const msg = (e: unknown) => (e instanceof AppError ? e.message : e instanceof Error ? e.message : String(e));

async function setTarget(videoId: string, platform: Platform, patch: Partial<Target>) {
  await supabase.from("vu_targets").update(patch).eq("video_id", videoId).eq("platform", platform);
}

/** Saves the video, then sends the original file to each chosen network. */
export async function publish(plan: Plan, onState: (s: LiveState) => void): Promise<{ videoId: string; state: LiveState }> {
  const { file, copy, platforms, dueAt } = plan;
  const { data: v, error } = await supabase.from("vu_videos").insert({
    topic: plan.topic || null,
    title: copy.yt.title || file.name,
    copy,
    file_name: file.name,
    file_size: file.size,
    service: plan.service,
    price: 0, // set by the database from the current prices
    scheduled_at: dueAt,
  }).select("id").single();
  if (error || !v) throw new AppError("save_failed", "לא הצלחתי לשמור את הסרטון. בדוק את החיבור לאינטרנט.");
  const videoId = v.id as string;

  await supabase.from("vu_targets").insert(platforms.map((platform) => ({ video_id: videoId, platform, status: "uploading" })));

  const state: LiveState = {};
  const emit = () => onState({ ...state });
  for (const p of platforms) state[p] = { progress: 0, status: "uploading" };
  emit();

  if (platforms.includes("yt")) {
    try {
      const ytId = await uploadYouTube(file, copy.yt.title, copy.yt.description, dueAt, (f) => {
        state.yt = { progress: f, status: "uploading" }; emit();
      });
      const status = dueAt ? "scheduled" : "published";
      state.yt = { progress: 1, status }; emit();
      await setTarget(videoId, "yt", { status, external_id: ytId, progress: 1, published_at: dueAt ? null : new Date().toISOString() });
    } catch (e) {
      state.yt = { progress: 0, status: "failed", error: msg(e) }; emit();
      await setTarget(videoId, "yt", { status: "failed", error: msg(e) });
    }
  }

  const social = platforms.filter((p): p is "ig" | "tt" => p !== "yt");
  if (social.length) {
    let assetId: string | null = null;
    try {
      assetId = await uploadBuffer(file, (f) => {
        for (const p of social) state[p] = { progress: f, status: "uploading" };
        emit();
      });
    } catch (e) {
      for (const p of social) {
        state[p] = { progress: 0, status: "failed", error: msg(e) };
        await setTarget(videoId, p, { status: "failed", error: msg(e) });
      }
      emit();
    }
    if (assetId) {
      for (const p of social) {
        try {
          const r = await bufferPost(p, assetId, copy[p].caption, dueAt);
          // shareNow posts are "sending" until the next sync confirms they were sent.
          const status = r.status === "sent" ? "published" : dueAt ? "scheduled" : "pending";
          state[p] = { progress: 1, status }; emit();
          await setTarget(videoId, p, { status, external_id: r.postId, asset_id: assetId, progress: 1 });
        } catch (e) {
          state[p] = { progress: 1, status: "failed", error: msg(e) }; emit();
          await setTarget(videoId, p, { status: "failed", error: msg(e), asset_id: assetId });
        }
      }
    }
  }
  return { videoId, state };
}

/** Asks YouTube and Buffer what happened to scheduled / sending posts and stores the answer. */
export async function syncStatuses(targets: Target[]): Promise<number> {
  const open = targets.filter((t) => (t.status === "scheduled" || t.status === "pending") && t.external_id);
  if (!open.length) return 0;
  let changed = 0;

  const yt = open.filter((t) => t.platform === "yt");
  if (yt.length) {
    const { videos } = await syncYouTube(yt.map((t) => t.external_id!)).catch(() => ({ videos: {} as Record<string, never> }));
    for (const t of yt) {
      const s = videos[t.external_id!];
      if (!s) continue;
      if (s.uploadStatus === "failed" || s.uploadStatus === "rejected") {
        await supabase.from("vu_targets").update({ status: "failed", error: `יוטיוב: ${s.failureReason ?? s.rejectionReason ?? s.uploadStatus}` }).eq("id", t.id);
        changed++;
      } else if (s.privacyStatus === "public") {
        await supabase.from("vu_targets").update({ status: "published", published_at: new Date().toISOString() }).eq("id", t.id);
        changed++;
      }
    }
  }

  const bf = open.filter((t) => t.platform !== "yt");
  if (bf.length) {
    const { posts } = await syncBuffer(bf.map((t) => t.external_id!)).catch(() => ({ posts: {} as Record<string, never> }));
    for (const t of bf) {
      const p = posts[t.external_id!];
      if (!p) continue;
      if (p.status === "sent") {
        await supabase.from("vu_targets").update({ status: "published", published_at: p.sentAt ?? new Date().toISOString() }).eq("id", t.id);
        changed++;
      } else if (p.status === "error") {
        await supabase.from("vu_targets").update({ status: "failed", error: p.error?.message ?? "Buffer דיווח על שגיאה" }).eq("id", t.id);
        changed++;
      }
    }
  }
  return changed;
}
