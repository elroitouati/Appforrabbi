import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useEffect, useRef, useState } from "react";
import { Platform as RN, Pressable, ScrollView, View } from "react-native";
import { AppError, connections, writeCopy, type Connections, type PickedFile } from "../api";
import { publish, type LiveState } from "../publish";
import type { Copy, Platform } from "../supabase";
import { radius, space } from "../theme";
import {
  Button, Field, fmtDate, fmtSize, fmtTime, Label, Panel, PF_NAME, PlatformMark, Seg, T, useC,
} from "../ui";

const EMPTY: Copy = { yt: { title: "", description: "" }, ig: { caption: "" }, tt: { caption: "" } };
const LIMIT = { yt: 5000, ig: 2200, tt: 2200 } as const;
const ALL: Platform[] = ["yt", "ig", "tt"];

type Step = "pick" | "edit" | "sending" | "done";

// Used when the AI is off or fails, so the rabbi is never blocked.
function fallbackCopy(name: string, said = ""): Copy {
  const t = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 100) || "שיעור חדש";
  const d = said.trim().slice(0, 2000);
  return { yt: { title: t, description: d }, ig: { caption: d || t }, tt: { caption: t } };
}

function tomorrowAt8pm() {
  const d = new Date(Date.now() + 864e5);
  d.setHours(20, 0, 0, 0);
  return d;
}

export default function UploadScreen() {
  const c = useC();
  const [step, setStep] = useState<Step>("pick");
  const [file, setFile] = useState<PickedFile | null>(null);
  const [pickError, setPickError] = useState("");
  const [topic, setTopic] = useState("");
  const [copy, setCopy] = useState<Copy>(EMPTY);
  const [tab, setTab] = useState<Platform>("yt");
  const [ai, setAi] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" });
  const [chosen, setChosen] = useState<Record<Platform, boolean>>({ yt: true, ig: true, tt: true });
  const [when, setWhen] = useState<"now" | "later">("now");
  const [due, setDue] = useState<Date>(tomorrowAt8pm());
  const [iosPicker, setIosPicker] = useState(false);
  const [service, setService] = useState<"up" | "social">("up");
  const [conn, setConn] = useState<Connections | null>(null);
  const [live, setLive] = useState<LiveState>({});
  const [fatal, setFatal] = useState("");
  const [more, setMore] = useState(false);
  const [queued, setQueued] = useState(false);
  const [aiFor, setAiFor] = useState<string | null>(null); // the text the current copy was written from
  const aiReq = useRef(0);

  useEffect(() => { connections().then(setConn).catch(() => setConn({ yt: false, ig: false, tt: false })); }, []);

  async function pick() {
    setPickError("");
    const r = await DocumentPicker.getDocumentAsync({ type: "video/*", copyToCacheDirectory: true, multiple: false });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    const size = a.size ?? new File(a.uri).size ?? 0;
    if (!size) { setPickError("לא הצלחתי לקרוא את הקובץ. נסה לבחור אותו שוב."); return; }
    const f = { uri: a.uri, name: a.name, size, mime: a.mimeType ?? "video/mp4" };
    setFile(f);
    setCopy(fallbackCopy(f.name));
    setStep("edit");
  }

  async function runAi(f: PickedFile | null = file) {
    if (!f) return;
    const id = ++aiReq.current;
    setAi({ busy: true, error: "" });
    try {
      const out = await writeCopy(topic, f.name);
      if (id !== aiReq.current) return; // stopped or replaced
      setCopy(out);
      setAiFor(topic);
      setAi({ busy: false, error: "" });
    } catch (e) {
      if (id !== aiReq.current) return;
      setCopy(fallbackCopy(f.name, topic));
      setAiFor(topic);
      setAi({ busy: false, error: e instanceof AppError ? e.message : "ה-AI לא זמין כרגע. אפשר לכתוב ידנית." });
    }
  }
  const stopAi = () => { aiReq.current++; setQueued(false); setAi({ busy: false, error: "" }); };

  function openDue() {
    if (RN.OS === "android") {
      DateTimePickerAndroid.open({
        value: due, mode: "date", minimumDate: new Date(),
        onChange: (e, d) => {
          if (e.type !== "set" || !d) return;
          DateTimePickerAndroid.open({
            value: d, mode: "time", is24Hour: true,
            onChange: (e2, t) => { if (e2.type === "set" && t) setDue(t); },
          });
        },
      });
    } else setIosPicker(true);
  }

  const platforms = ALL.filter((p) => chosen[p]);
  const notConnected = conn ? platforms.filter((p) => !conn[p]) : [];
  const dueInPast = when === "later" && due.getTime() <= Date.now() + 60_000;
  const titleMissing = chosen.yt && aiFor !== null && !copy.yt.title.trim();
  const blocked = !topic.trim() ? "קודם כותבים מה נאמר בסרטון"
    : !platforms.length ? "צריך לבחור לפחות רשת אחת"
    : dueInPast ? "צריך לבחור מועד עתידי"
    : titleMissing ? "צריך כותרת ליוטיוב"
    : notConnected.length ? `${notConnected.map((p) => PF_NAME[p]).join(" ו")} עוד לא מחובר${notConnected.length > 1 ? "ים" : ""}`
    : "";
  const n = platforms.length;
  const where = n === 3 ? "לכל הרשתות" : n === 1 ? "לרשת אחת" : `ל-${n} רשתות`;
  const label = blocked || (queued ? "כותב כותרת ותיאור ושולח…" : `${when === "later" ? "תזמון" : "שליחה"} ${where}`);

  // Pressed while the AI is still writing: send as soon as it finishes.
  useEffect(() => { if (queued && !ai.busy) { setQueued(false); send(); } }, [queued, ai.busy]);

  async function send() {
    if (!file || blocked) return;
    if (ai.busy) { setQueued(true); return; }
    // The text changed since the copy was written (or nothing written yet): write first, then send.
    if (aiFor !== topic) { setQueued(true); runAi(); return; }
    setStep("sending");
    setFatal("");
    await activateKeepAwakeAsync().catch(() => {});
    try {
      await publish(
        { file, topic, copy, platforms, dueAt: when === "later" ? due.toISOString() : null, service },
        setLive,
      );
      setStep("done");
    } catch (e) {
      setFatal(e instanceof AppError ? e.message : "משהו השתבש. נסה שוב.");
      setStep("edit");
    } finally {
      deactivateKeepAwake();
      // The picked copy in the cache is no longer needed.
      try { new File(file.uri).delete(); } catch {}
    }
  }

  function reset() {
    setStep("pick"); setFile(null); setTopic(""); setCopy(EMPTY); setTab("yt"); setLive({});
    setWhen("now"); setDue(tomorrowAt8pm()); setService("up"); setFatal(""); setAi({ busy: false, error: "" });
    setMore(false); setQueued(false); setAiFor(null); aiReq.current++;
  }

  // ---------- pick ----------
  if (step === "pick") {
    return (
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.xl }}>
        <View style={{ gap: 6 }}>
          <T size={36} weight="black">סרטון חדש</T>
          <T color={c.ink2}>בוחרים את הסרטון הערוך ולוחצים על כפתור אחד. כותבים במה עוסק הסרטון, ו-AI כותב ממנו כותרת ותיאור.</T>
        </View>
        <Pressable onPress={pick} accessibilityRole="button" accessibilityLabel="בחירת סרטון"
          style={({ pressed }) => ({
            minHeight: 300, borderRadius: radius.l, borderWidth: 2, borderStyle: "dashed",
            borderColor: pressed ? c.brick : c.line2, backgroundColor: pressed ? c.brickSoft : c.panel,
            alignItems: "center", justifyContent: "center", gap: space.m, padding: space.xxl,
          })}>
          <View style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}>
            <T size={30} weight="bold" color={c.onInk} center ltr>↑</T>
          </View>
          <T size={21} weight="bold" center>בחירת הסרטון הערוך</T>
          <T color={c.ink2} center>MP4 או MOV, עד 1GB</T>
        </Pressable>
        {pickError ? <T color={c.brick} weight="bold">{pickError}</T> : null}
      </ScrollView>
    );
  }

  // ---------- sending / done ----------
  if (step === "sending" || step === "done") {
    const failed = platforms.filter((p) => live[p]?.status === "failed");
    return (
      <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.l }}>
        <T size={30} weight="black">
          {step === "sending" ? "מעלה…" : failed.length === platforms.length ? "ההעלאה נכשלה" : failed.length ? "הסתיים חלקית" : when === "later" ? "הסרטון מתוזמן" : "הסרטון בדרך"}
        </T>
        <T color={c.ink2}>
          {step === "sending"
            ? "הקובץ נשלח כמו שהוא, באיכות המקורית. אל תסגור את האפליקציה עד שזה מסתיים."
            : when === "later" ? `יעלה ב-${fmtDate(due)} בשעה ${fmtTime(due)}.` : "אפשר לסגור את האפליקציה."}
        </T>
        <Panel style={{ gap: space.l }}>
          {platforms.map((p) => {
            const s = live[p];
            const pct = Math.round((s?.progress ?? 0) * 100);
            const txt = !s ? "ממתין" : s.status === "failed" ? "נכשל"
              : s.status === "uploading" ? `${pct}%` : s.status === "scheduled" ? "מתוזמן" : s.status === "pending" ? "נשלח" : "עלה";
            return (
              <View key={p} style={{ gap: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
                  <PlatformMark p={p} />
                  <T weight="bold" style={{ flex: 1 }}>{PF_NAME[p]}</T>
                  <T weight="bold" color={s?.status === "failed" ? c.brick : c.ink2}>{txt}</T>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: c.panel2, overflow: "hidden" }}>
                  <View style={{ height: 6, width: `${s?.status === "failed" ? 100 : pct}%`, backgroundColor: s?.status === "failed" ? c.brick : c.ink }} />
                </View>
                {s?.error ? <T size={14} color={c.brick}>{s.error}</T> : null}
              </View>
            );
          })}
        </Panel>
        {step === "done" ? <Button label="העלאת סרטון נוסף" onPress={reset} big /> : null}
      </ScrollView>
    );
  }

  // ---------- edit ----------
  const text = tab === "yt" ? copy.yt.description : copy[tab].caption;
  const setText = (v: string) =>
    setCopy((o) => (tab === "yt" ? { ...o, yt: { ...o.yt, description: v } } : { ...o, [tab]: { caption: v } }));

  return (
    <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.l }} keyboardShouldPersistTaps="handled">
      <Panel>
        <T weight="bold" size={18} ltr numberOfLines={2} style={{ textAlign: "right" }}>{file!.name}</T>
        <T color={c.ink2} size={14} ltr style={{ textAlign: "right" }}>{fmtSize(file!.size)}</T>
        <Button kind="link" label="החלפת קובץ" onPress={reset} style={{ alignSelf: "flex-start" }} />
        <View style={{ flexDirection: "row", gap: 10, marginTop: space.m, padding: space.m, borderRadius: radius.m, backgroundColor: c.panel2 }}>
          <T color={c.ok} weight="black">✓</T>
          <T size={14} color={c.ink2} style={{ flex: 1 }}>
            הקובץ נשלח כמו שהוא: אותו גודל ואותה איכות, בלי דחיסה מצדנו. כל רשת עדיין מעבדת סרטונים בעצמה, כמו בהעלאה ידנית.
          </T>
        </View>
      </Panel>

      <Panel>
        <Field label="מה נאמר בסרטון?" value={topic} onChangeText={setTopic} multiline
          placeholder="מקלידים או מקריאים בעזרת המיקרופון שבמקלדת. כמה משפטים מספיקים." />
        <T size={13} color={c.ink3}>מזה ה-AI כותב כותרת ותיאור לכל רשת.</T>
        {ai.busy ? <T size={14} weight="bold" color={c.ink2} style={{ marginTop: space.s }}>כותב כותרת ותיאור לכל רשת…</T>
          : ai.error ? <T size={14} weight="bold" color={c.brick} style={{ marginTop: space.s }}>{`${ai.error} הכותרת תהיה שם הקובץ.`}</T> : null}
      </Panel>

      {fatal ? <T weight="bold" color={c.brick}>{fatal}</T> : null}
      <Button label={label} onPress={send} disabled={!!blocked || queued} big />
      {!blocked && when === "later" ? (
        <T size={13} color={c.ink3} center>{`יעלה ב-${fmtDate(due)} בשעה ${fmtTime(due)}`}</T>
      ) : null}

      <Pressable onPress={() => setMore((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: more }}
        style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.s, borderTopWidth: 1, borderColor: c.line, marginTop: space.s }}>
        <T weight="bold" color={c.ink2} style={{ flex: 1 }}>בדיקה ועריכה לפני השליחה (לא חובה)</T>
        <T weight="bold" color={c.ink2} ltr>{more ? "▴" : "▾"}</T>
      </Pressable>

      {more ? <>
      <Panel>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
          <T size={20} weight="black" style={{ flex: 1 }}>כותרת ותיאור</T>
          {ai.busy
            ? <Button kind="ghost" label="עצירה" onPress={stopAi} style={{ minHeight: 40 }} />
            : <Button kind="ghost" label={copy.yt.title ? "כתיבה מחדש" : "כתיבה עם AI"} onPress={() => runAi()} style={{ minHeight: 40 }} />}
        </View>
        {aiFor === null && !ai.busy ? <T size={14} color={c.ink2} style={{ marginTop: space.s }}>כותבים קודם מה נאמר בסרטון ולוחצים על ״כתיבה עם AI״, או כותבים כאן ידנית.</T> : null}

        <View style={{ flexDirection: "row", borderBottomWidth: 1, borderColor: c.line, marginTop: space.l }} accessibilityRole="tablist">
          {ALL.map((p) => (
            <Pressable key={p} onPress={() => setTab(p)} accessibilityRole="tab" accessibilityState={{ selected: tab === p }}
              style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, minHeight: 44,
                borderBottomWidth: 2, borderColor: tab === p ? c.ink : "transparent", marginBottom: -1 }}>
              <PlatformMark p={p} size={16} />
              <T weight="bold" size={15} color={tab === p ? c.ink : c.ink2}>{PF_NAME[p]}</T>
            </Pressable>
          ))}
        </View>
        {tab === "yt" ? (
          <Field label="כותרת" value={copy.yt.title} onChangeText={(v) => setCopy((o) => ({ ...o, yt: { ...o.yt, title: v } }))}
            counter={{ n: copy.yt.title.length, max: 100 }} editable={!ai.busy} />
        ) : null}
        <Field label={tab === "yt" ? "תיאור" : "כיתוב"} value={text} onChangeText={setText} multiline editable={!ai.busy}
          counter={{ n: text.length, max: LIMIT[tab] }} />
      </Panel>

      <Panel>
        <T size={20} weight="black">לאן ומתי</T>
        <View style={{ gap: space.s, marginTop: space.m }}>
          {ALL.map((p) => {
            const on = chosen[p];
            const off = conn && !conn[p];
            return (
              <Pressable key={p} onPress={() => setChosen((o) => ({ ...o, [p]: !o[p] }))}
                accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                style={{ flexDirection: "row", alignItems: "center", gap: space.m, minHeight: 56, paddingHorizontal: 14,
                  borderRadius: radius.m, borderWidth: 1, borderColor: on ? c.ink : c.line, backgroundColor: on ? c.panel2 : "transparent" }}>
                <View style={{ width: 22, height: 22, borderRadius: 5, borderWidth: 2, borderColor: c.ink,
                  backgroundColor: on ? c.ink : "transparent", alignItems: "center", justifyContent: "center" }}>
                  {on ? <T size={13} weight="black" color={c.onInk} center ltr>✓</T> : null}
                </View>
                <PlatformMark p={p} />
                <T weight="bold" style={{ flex: 1 }}>{PF_NAME[p]}</T>
                <T size={13} color={off ? c.brick : c.ink3}>{off ? "לא מחובר" : p === "yt" ? "ישיר" : "Buffer"}</T>
              </Pressable>
            );
          })}
        </View>

        <View style={{ marginTop: space.l }}>
          <Label>מתי</Label>
          <Seg value={when} onChange={setWhen} options={[["now", "עכשיו"], ["later", "בתאריך ושעה"]]} />
          {when === "later" ? (
            <Pressable onPress={openDue} accessibilityRole="button" accessibilityLabel="בחירת תאריך ושעה"
              style={{ marginTop: space.s, minHeight: 48, borderWidth: 1, borderColor: dueInPast ? c.brick : c.line2,
                borderRadius: radius.s, paddingHorizontal: 14, justifyContent: "center" }}>
              <T weight="bold" ltr style={{ textAlign: "right" }}>{`${fmtDate(due)}  ${fmtTime(due)}`}</T>
            </Pressable>
          ) : null}
          {iosPicker ? (
            <DateTimePicker value={due} mode="datetime" minimumDate={new Date()}
              onChange={(_, d) => { setIosPicker(false); if (d) setDue(d); }} />
          ) : null}
        </View>

        <View style={{ marginTop: space.l }}>
          <Label>סוג שירות</Label>
          <Seg value={service} onChange={setService} options={[["up", "העלאה בלבד"], ["social", "כולל ניהול סושיאל"]]} />
        </View>
      </Panel>
      </> : null}
    </ScrollView>
  );
}
