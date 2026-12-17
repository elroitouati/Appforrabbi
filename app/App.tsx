import {
  Heebo_400Regular, Heebo_500Medium, Heebo_700Bold, Heebo_800ExtraBold, useFonts,
} from "@expo-google-fonts/heebo";
import type { Session } from "@supabase/supabase-js";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, useColorScheme, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import DashboardScreen from "./src/screens/DashboardScreen";
import SettingsScreen from "./src/screens/SettingsScreen";
import UploadScreen from "./src/screens/UploadScreen";
import { supabase, type Member } from "./src/supabase";
import { radius, space } from "./src/theme";
import { Button, ColorsProvider, Field, Panel, T, useC } from "./src/ui";

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function App() {
  const [fontsLoaded] = useFonts({ Heebo_400Regular, Heebo_500Medium, Heebo_700Bold, Heebo_800ExtraBold });
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const ready = fontsLoaded && session !== undefined;
  useEffect(() => { if (ready) SplashScreen.hideAsync().catch(() => {}); }, [ready]);
  if (!ready) return null;

  return (
    <SafeAreaProvider>
      <ColorsProvider>
        <Shell session={session} />
      </ColorsProvider>
    </SafeAreaProvider>
  );
}

function Shell({ session }: { session: Session | null }) {
  const c = useC();
  const scheme = useColorScheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={["top", "bottom"]}>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      {session ? <Main userId={session.user.id} /> : <Login />}
    </SafeAreaView>
  );
}

type Tab = "upload" | "dashboard" | "settings";

function Main({ userId }: { userId: string }) {
  const c = useC();
  const [member, setMember] = useState<Member | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("upload");

  useEffect(() => {
    supabase.from("vu_members").select("role, display_name").eq("user_id", userId).maybeSingle()
      .then(({ data }) => setMember((data as Member) ?? null));
  }, [userId]);

  if (member === undefined) return null;
  if (member === null) {
    return (
      <View style={{ flex: 1, padding: space.xl, justifyContent: "center", gap: space.l }}>
        <T size={28} weight="black">אין גישה</T>
        <T color={c.ink2}>החשבון הזה עוד לא הוגדר באפליקציה. בקש מאלרואי להוסיף אותו.</T>
        <Button kind="ghost" label="התנתקות" onPress={() => supabase.auth.signOut()} />
      </View>
    );
  }
  const admin = member.role === "admin";
  const tabs: [Tab, string][] = [["upload", "העלאה"], ["dashboard", admin ? "דשבורד" : "הסרטונים שלי"], ["settings", "הגדרות"]];

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>
        {tab === "upload" ? <UploadScreen /> : tab === "dashboard" ? <DashboardScreen admin={admin} /> : <SettingsScreen admin={admin} name={member.display_name} />}
      </View>
      <View style={{ flexDirection: "row", gap: 4, margin: space.m, padding: 4, borderRadius: radius.pill,
        backgroundColor: c.panel, borderWidth: 1, borderColor: c.line }} accessibilityRole="tablist">
        {tabs.map(([k, label]) => (
          <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}
            style={{ flex: 1, minHeight: 48, borderRadius: radius.pill, alignItems: "center", justifyContent: "center",
              backgroundColor: tab === k ? c.ink : "transparent" }}>
            <T weight="bold" size={15} color={tab === k ? c.onInk : c.ink2} center>{label}</T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Login() {
  const c = useC();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signIn() {
    setBusy(true); setError("");
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setError("האימייל או הסיסמה לא נכונים");
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: space.xl, gap: space.xl }}
        keyboardShouldPersistTaps="handled">
        <View style={{ gap: 6 }}>
          <View style={{ width: 52, height: 52, borderRadius: 14, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}>
            <T size={22} color={c.onInk} center ltr>▶</T>
          </View>
          <T size={36} weight="black" style={{ marginTop: space.m }}>מעלה הסרטונים</T>
          <T color={c.ink2}>מעלים סרטון אחד, והוא מגיע ליוטיוב, אינסטגרם וטיקטוק.</T>
        </View>
        <Panel>
          <Field label="אימייל" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address"
            autoComplete="email" textContentType="emailAddress" style={{ textAlign: "left", writingDirection: "ltr" }} />
          <Field label="סיסמה" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password"
            textContentType="password" onSubmitEditing={signIn} style={{ textAlign: "left", writingDirection: "ltr" }} />
          {error ? <T color={c.brick} weight="bold" style={{ marginTop: space.m }}>{error}</T> : null}
          <Button label="כניסה" onPress={signIn} busy={busy} disabled={!email || !password} big style={{ marginTop: space.xl }} />
        </Panel>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
