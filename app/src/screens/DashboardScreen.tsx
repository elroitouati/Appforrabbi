import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, TextInput, View } from "react-native";
import { syncStatuses } from "../publish";
import { supabase, type Target, type Video } from "../supabase";
import { font, radius, space } from "../theme";
import { Button, fmtDate, fmtTime, MONTHS, Panel, PF_NAME, PlatformMark, T, useC } from "../ui";

type Overall = "published" | "scheduled" | "failed";
function overall(v: Video): Overall {
  const s = v.vu_targets.map((t) => t.status);
  if (s.includes("failed")) return "failed";
  if (s.some((x) => x === "scheduled" || x === "pending" || x === "uploading")) return "scheduled";
  return "published";
}
// A video is billable once it actually went up somewhere.
const billable = (v: Video) => v.vu_targets.some((t) => t.status === "published");

function summary(v: Video) {
  const failed = v.vu_targets.filter((t) => t.status === "failed").map((t) => PF_NAME[t.platform]);
  if (failed.length) return `נכשל ב${failed.join(" וב")}`;
  if (v.vu_targets.some((t) => t.status === "uploading")) return "עולה עכשיו…";
  if (v.vu_targets.some((t) => t.status === "pending")) return "נשלח…";
  if (v.vu_targets.some((t) => t.status === "scheduled")) return "מתוזמן";
  return v.vu_targets.length === 3 ? "עלה לכל הרשתות" : "עלה";
}

export default function DashboardScreen({ admin }: { admin: boolean }) {
  const c = useC();
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const now = new Date();
  const [month, setMonth] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [filter, setFilter] = useState<"all" | "scheduled" | "failed">("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async (sync: boolean) => {
    setError("");
    const from = new Date(month.y, month.m, 1).toISOString();
    const to = new Date(month.y, month.m + 1, 1).toISOString();
    // A video belongs to the month it was scheduled for, or created in if it went up right away.
    const { data, error } = await supabase
      .from("vu_videos")
      .select("*, vu_targets(*)")
      .or(`and(scheduled_at.gte.${from},scheduled_at.lt.${to}),and(scheduled_at.is.null,created_at.gte.${from},created_at.lt.${to})`)
      .order("created_at", { ascending: false });
    if (error) { setError("לא הצלחתי לטעון את הסרטונים. משוך למטה כדי לנסות שוב."); return; }
    let rows = (data ?? []) as Video[];
    if (sync) {
      const changed = await syncStatuses(rows.flatMap((v) => v.vu_targets)).catch(() => 0);
      if (changed) {
        const again = await supabase.from("vu_videos").select("*, vu_targets(*)")
          .in("id", rows.map((v) => v.id)).order("created_at", { ascending: false });
        if (again.data) rows = again.data as Video[];
      }
    }
    setVideos(rows);
  }, [month]);

  useEffect(() => { setVideos(null); load(true); }, [load]);

  const refresh = async () => { setRefreshing(true); await load(true); setRefreshing(false); };
  const shift = (n: number) => setMonth(({ y, m }) => {
    const d = new Date(y, m + n, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  const stats = useMemo(() => {
    const vs = videos ?? [];
    const paid = vs.filter(billable);
    const up = paid.filter((v) => v.service === "up");
    const so = paid.filter((v) => v.service === "social");
    const sum = (a: Video[]) => a.reduce((s, v) => s + v.price, 0);
    return {
      total: sum(paid), up: up.length, upSum: sum(up), so: so.length, soSum: sum(so),
      pending: sum(vs.filter((v) => !billable(v) && overall(v) === "scheduled")),
      published: vs.filter((v) => overall(v) === "published").length,
      scheduled: vs.filter((v) => overall(v) === "scheduled").length,
      failed: vs.filter((v) => overall(v) === "failed").length,
    };
  }, [videos]);

  const rows = (videos ?? []).filter((v) =>
    (filter === "all" || overall(v) === filter) &&
    (!q.trim() || v.title.includes(q.trim()) || v.file_name.includes(q.trim())));

  async function setService(v: Video, service: "up" | "social") {
    const { data, error } = await supabase.from("vu_videos").update({ service }).eq("id", v.id).select("*, vu_targets(*)").single();
    if (error || !data) { setError("השינוי לא נשמר. נסה שוב."); return; }
    setVideos((list) => list?.map((x) => (x.id === v.id ? (data as Video) : x)) ?? null);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.l }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      {admin ? (
        <View style={{ backgroundColor: c.ink, borderRadius: radius.l, padding: space.xxl, gap: space.m }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <T color={c.onInk} style={{ opacity: 0.72 }}>מגיע לך החודש</T>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <MonthBtn label="›" onPress={() => shift(-1)} a11y="חודש קודם" />
              <T weight="bold" color={c.onInk} center style={{ minWidth: 92 }}>{`${MONTHS[month.m]} ${month.y}`}</T>
              <MonthBtn label="‹" onPress={() => shift(1)} a11y="חודש הבא" />
            </View>
          </View>
          {videos === null
            ? <View style={{ height: 84, width: 160, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.12)" }} />
            : (
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
                <T size={76} weight="black" color={c.onInk} ltr style={{ lineHeight: 84 }}>{stats.total.toLocaleString("he-IL")}</T>
                <T size={32} weight="bold" color={c.onInk} style={{ opacity: 0.7, marginBottom: 8 }}>₪</T>
              </View>
            )}
          <BreakRow label={`העלאה בלבד · ${stats.up} סרטונים`} value={`${stats.upSum} ₪`} />
          <BreakRow label={`כולל סושיאל · ${stats.so} סרטונים`} value={`${stats.soSum} ₪`} />
          {stats.pending ? <BreakRow label="יתווסף כשהמתוזמנים יעלו" value={`+${stats.pending} ₪`} /> : null}
        </View>
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <T size={30} weight="black">הסרטונים שלי</T>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <MonthBtn label="›" onPress={() => shift(-1)} a11y="חודש קודם" light />
            <T weight="bold" center style={{ minWidth: 92 }}>{`${MONTHS[month.m]} ${month.y}`}</T>
            <MonthBtn label="‹" onPress={() => shift(1)} a11y="חודש הבא" light />
          </View>
        </View>
      )}

      <View style={{ flexDirection: "row", gap: space.m }}>
        <Stat n={stats.published} label="עלו" />
        <Stat n={stats.scheduled} label="מתוזמנים" />
        <Stat n={stats.failed} label="דורשים טיפול" alert={stats.failed > 0} />
      </View>

      <Panel style={{ padding: 0 }}>
        <View style={{ padding: space.l, gap: space.m, borderBottomWidth: 1, borderColor: c.line }}>
          <T size={20} weight="black">כל הסרטונים</T>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {([["all", "הכול"], ["scheduled", "מתוזמנים"], ["failed", "נכשלו"]] as const).map(([k, l]) => (
              <Pressable key={k} onPress={() => setFilter(k)} accessibilityRole="button" accessibilityState={{ selected: filter === k }}
                style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, justifyContent: "center",
                  borderWidth: 1, borderColor: filter === k ? c.ink : c.line2, backgroundColor: filter === k ? c.ink : "transparent" }}>
                <T size={14} weight="medium" color={filter === k ? c.onInk : c.ink}>{l}</T>
              </Pressable>
            ))}
          </View>
          <TextInput value={q} onChangeText={setQ} placeholder="חיפוש לפי שם" placeholderTextColor={c.ink3}
            accessibilityLabel="חיפוש סרטון"
            style={{ minHeight: 44, borderWidth: 1, borderColor: c.line2, borderRadius: radius.pill, paddingHorizontal: 14,
              fontFamily: font.regular, fontSize: 16, color: c.ink, textAlign: "right" }} />
        </View>

        {error ? <T color={c.brick} weight="bold" style={{ padding: space.l }}>{error}</T> : null}

        {videos === null ? (
          [0, 1, 2].map((i) => (
            <View key={i} style={{ padding: space.l, gap: 8, borderBottomWidth: 1, borderColor: c.line }}>
              <View style={{ height: 16, width: "70%", borderRadius: 6, backgroundColor: c.panel2 }} />
              <View style={{ height: 12, width: "40%", borderRadius: 6, backgroundColor: c.panel2 }} />
            </View>
          ))
        ) : !videos.length ? (
          <View style={{ padding: space.xxxl, gap: space.s, alignItems: "center" }}>
            <T size={19} weight="bold" center>{`אין סרטונים ב${MONTHS[month.m]}`}</T>
            <T color={c.ink2} center>כשיועלה סרטון, הוא יופיע כאן עם הסטטוס של כל רשת.</T>
          </View>
        ) : !rows.length ? (
          <View style={{ padding: space.xxxl, gap: space.m, alignItems: "center" }}>
            <T size={19} weight="bold" center>אין סרטונים שמתאימים לסינון</T>
            <Button kind="ghost" label="ניקוי הסינון" onPress={() => { setFilter("all"); setQ(""); }} />
          </View>
        ) : rows.map((v) => {
          const d = new Date(v.scheduled_at ?? v.created_at);
          const o = overall(v);
          const isOpen = open === v.id;
          return (
            <Pressable key={v.id} onPress={() => setOpen(isOpen ? null : v.id)} accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              style={{ padding: space.l, gap: 8, borderBottomWidth: 1, borderColor: c.line }}>
              <View style={{ flexDirection: "row", gap: space.m }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T weight="bold" numberOfLines={isOpen ? undefined : 2}>{v.title}</T>
                  <T size={13} color={c.ink3} ltr numberOfLines={1} style={{ textAlign: "right" }}>{v.file_name}</T>
                </View>
                {admin ? <T size={17} weight="black" ltr>{`${v.price} ₪`}</T> : null}
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <T size={14} color={c.ink2} ltr>{`${fmtDate(d)} ${fmtTime(d)}`}</T>
                <T size={14} color={c.ink3}>·</T>
                {v.vu_targets.map((t) => <StatusChip key={t.id} t={t} />)}
              </View>
              <T size={13} weight={o === "failed" ? "bold" : "regular"} color={o === "failed" ? c.brick : c.ink2}>{summary(v)}</T>
              {isOpen ? (
                <View style={{ gap: space.s, marginTop: space.s }}>
                  {v.vu_targets.filter((t) => t.error).map((t) => (
                    <T key={t.id} size={14} color={c.brick}>{`${PF_NAME[t.platform]}: ${t.error}`}</T>
                  ))}
                  {admin ? (
                    <View style={{ flexDirection: "row", gap: 4, backgroundColor: c.panel2, borderRadius: radius.m, padding: 4 }}>
                      {([["up", "העלאה בלבד"], ["social", "כולל סושיאל"]] as const).map(([k, l]) => (
                        <Pressable key={k} onPress={() => setService(v, k)} accessibilityRole="radio" accessibilityState={{ selected: v.service === k }}
                          style={{ flex: 1, minHeight: 40, borderRadius: 9, alignItems: "center", justifyContent: "center",
                            backgroundColor: v.service === k ? c.panel : "transparent" }}>
                          <T size={14} weight="bold" color={v.service === k ? c.ink : c.ink2} center>{l}</T>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </Panel>
    </ScrollView>
  );
}

function MonthBtn({ label, onPress, a11y, light }: { label: string; onPress: () => void; a11y: string; light?: boolean }) {
  const c = useC();
  const col = light ? c.ink : c.onInk;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y} hitSlop={6}
      style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: light ? c.line2 : "rgba(128,128,128,0.45)",
        alignItems: "center", justifyContent: "center" }}>
      <T size={22} weight="bold" color={col} center ltr style={{ lineHeight: 26 }}>{label}</T>
    </Pressable>
  );
}

function BreakRow({ label, value }: { label: string; value: string }) {
  const c = useC();
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderColor: "rgba(128,128,128,0.35)", paddingTop: 8 }}>
      <T size={15} color={c.onInk} style={{ opacity: 0.75 }}>{label}</T>
      <T size={15} weight="bold" color={c.onInk} ltr>{value}</T>
    </View>
  );
}

function Stat({ n, label, alert }: { n: number; label: string; alert?: boolean }) {
  const c = useC();
  return (
    <Panel style={{ flex: 1, padding: space.l, gap: 2 }}>
      <T size={34} weight="black" color={alert ? c.brick : c.ink} ltr style={{ textAlign: "right" }}>{String(n)}</T>
      <T size={14} color={c.ink2}>{label}</T>
    </Panel>
  );
}

const CHIP_TXT: Record<Target["status"], string> = {
  published: "✓", scheduled: "◷", pending: "…", uploading: "…", failed: "נכשל",
};
function StatusChip({ t }: { t: Target }) {
  const c = useC();
  const fail = t.status === "failed";
  return (
    <View accessible accessibilityLabel={`${PF_NAME[t.platform]}: ${t.status}`}
      style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill,
        borderWidth: 1, borderStyle: t.status === "scheduled" ? "dashed" : "solid",
        borderColor: fail ? c.brick : c.line2, backgroundColor: fail ? c.brickSoft : t.status === "published" ? c.panel2 : "transparent" }}>
      <PlatformMark p={t.platform} size={14} />
      <T size={12} weight="bold" color={fail ? c.brick : t.status === "published" ? c.ok : c.ink2}>{CHIP_TXT[t.status]}</T>
    </View>
  );
}
