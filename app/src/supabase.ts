import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { AppState } from "react-native";

// Public values: the publishable key is meant to ship inside the app.
// Access is enforced by Row Level Security and the vu_members table.
export const SUPABASE_URL = "https://iqekfoywkywyhlpgmhwy.supabase.co";
export const SUPABASE_KEY = "sb_publishable_bVFh3oTolUGUDzXsu3i4uQ_9eBPe_k-";

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

AppState.addEventListener("change", (state) => {
  if (state === "active") supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

export type Platform = "yt" | "ig" | "tt";
export type TargetStatus = "pending" | "uploading" | "scheduled" | "published" | "failed";

export type Target = {
  id: string;
  video_id: string;
  platform: Platform;
  status: TargetStatus;
  progress: number;
  external_id: string | null;
  asset_id: string | null;
  error: string | null;
  published_at: string | null;
};

export type Video = {
  id: string;
  created_by: string;
  topic: string | null;
  title: string;
  copy: Copy;
  file_name: string;
  file_size: number;
  service: "up" | "social";
  price: number;
  scheduled_at: string | null;
  created_at: string;
  vu_targets: Target[];
};

export type Copy = {
  yt: { title: string; description: string };
  ig: { caption: string };
  tt: { caption: string };
};

export type Member = { role: "admin" | "uploader"; display_name: string };
