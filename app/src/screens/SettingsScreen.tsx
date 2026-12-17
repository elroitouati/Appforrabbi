import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { connections, type Connections } from "../api";
import { supabase } from "../supabase";
import { space } from "../theme";
import { Button, Field, Panel, PF_NAME, PlatformMark, T, useC } from "../ui";

export default function SettingsScreen({ admin, name }: { admin: boolean; name: string }) {
  const c = useC();
  const [up, setUp] = useState("");
  const [social, setSocial] = useState("");
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [conn, setConn] = useState<Connections | null>(null);

  useEffect(() => {
    supabase.from("vu_settings").select("price_upload, price_social").eq("id", 1).single().then(({ data }) => {
      if (data) { setUp(String(data.price_upload)); setSocial(String(data.price_social)); }
    });
    connections().then(setConn).catch(() => setConn({ yt: false, ig: false, tt: false }));
  }, []);

  const valid = /^\d{1,4}$/.test(up) && /^\d{1,4}$/.test(social);
  async function save() {
    setSaved("saving");
    const { error } = await supabase.from("vu_settings")
      .update({ price_upload: Number(up), price_social: Number(social) }).eq("id", 1);
    setSaved(error ? "error" : "saved");
  }

  return (
    <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.l }} keyboardShouldPersistTaps="handled">
      <T size={36} weight="black">הגדרות</T>

      {admin ? (
        <Panel>
          <T size={20} weight="black">מחירים</T>
          <T size={15} color={c.ink2} style={{ marginTop: 4 }}>
            המחיר נקבע לכל סרטון ברגע ההעלאה, כך ששינוי כאן חל רק על סרטונים חדשים.
          </T>
          <Field label="העלאה בלבד, לסרטון (₪)" value={up} onChangeText={(v) => { setUp(v.replace(/\D/g, "")); setSaved("idle"); }}
            keyboardType="number-pad" />
          <Field label="כולל ניהול סושיאל, לסרטון (₪)" value={social} onChangeText={(v) => { setSocial(v.replace(/\D/g, "")); setSaved("idle"); }}
            keyboardType="number-pad" />
          <Button label={saved === "saved" ? "המחירים נשמרו" : "שמירת מחירים"} onPress={save} busy={saved === "saving"}
            disabled={!valid || saved === "saved"} style={{ marginTop: space.l }} />
          {saved === "error" ? <T color={c.brick} weight="bold" style={{ marginTop: space.s }}>השמירה נכשלה. נסה שוב.</T> : null}
        </Panel>
      ) : null}

      <Panel>
        <T size={20} weight="black">חשבונות מחוברים</T>
        <T size={15} color={c.ink2} style={{ marginTop: 4 }}>החיבור לרשתות נעשה בצד השרת. האפליקציה לא שומרת סיסמאות של הרשתות.</T>
        {(["yt", "ig", "tt"] as const).map((p) => (
          <View key={p} style={{ flexDirection: "row", alignItems: "center", gap: space.m, paddingVertical: 14, borderTopWidth: 1, borderColor: c.line, marginTop: p === "yt" ? space.m : 0 }}>
            <PlatformMark p={p} size={26} />
            <View style={{ flex: 1 }}>
              <T weight="bold">{PF_NAME[p]}</T>
              <T size={13} color={c.ink3}>{p === "yt" ? "ישירות ליוטיוב, הקובץ המקורי" : p === "ig" ? "דרך Buffer · Reels" : "דרך Buffer"}</T>
            </View>
            <T size={13} weight="bold" color={conn === null ? c.ink3 : conn[p] ? c.ok : c.ink2}>
              {conn === null ? "בודק…" : conn[p] ? "מחובר" : "לא מחובר"}
            </T>
          </View>
        ))}
      </Panel>

      <Panel>
        <T color={c.ink2}>{`מחובר בתור ${name}`}</T>
        <Button kind="ghost" label="התנתקות" onPress={() => supabase.auth.signOut()} style={{ marginTop: space.m }} />
      </Panel>
    </ScrollView>
  );
}
