import { createContext, useContext, type ReactNode } from "react";
import {
  ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from "react-native";
import { font, radius, space, useColors, type Colors } from "./theme";

const ColorsCtx = createContext<Colors | null>(null);
export function ColorsProvider({ children }: { children: ReactNode }) {
  return <ColorsCtx.Provider value={useColors()}>{children}</ColorsCtx.Provider>;
}
export const useC = () => useContext(ColorsCtx)!;

type TProps = {
  children: ReactNode;
  size?: number;
  weight?: keyof typeof font;
  color?: string;
  style?: StyleProp<TextStyle>;
  center?: boolean;
  numberOfLines?: number;
  ltr?: boolean; // numbers, file names, times: always left-to-right
};
/** Text that starts at the right edge in RTL ("left" means "start" in React Native). */
export function T({ children, size = 16, weight = "regular", color, style, center, numberOfLines, ltr }: TProps) {
  const c = useC();
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[
        {
          fontFamily: font[weight],
          fontSize: size,
          lineHeight: Math.round(size * (size >= 28 ? 1.15 : 1.55)),
          color: color ?? c.ink,
          textAlign: center ? "center" : "left",
          writingDirection: ltr ? "ltr" : "rtl",
          fontVariant: ["tabular-nums"],
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useC();
  return (
    <View style={[{ backgroundColor: c.panel, borderColor: c.line, borderWidth: 1, borderRadius: radius.l, padding: space.xl }, style]}>
      {children}
    </View>
  );
}

type BtnProps = {
  label: string;
  onPress: () => void;
  kind?: "primary" | "ghost" | "link";
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  big?: boolean;
};
export function Button({ label, onPress, kind = "primary", disabled, busy, style, big }: BtnProps) {
  const c = useC();
  if (kind === "link") {
    return (
      <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button"
        style={({ pressed }) => [{ paddingVertical: 6, opacity: pressed ? 0.6 : disabled ? 0.4 : 1 }, style]}>
        <T weight="bold" size={15} color={c.brick}>{label}</T>
      </Pressable>
    );
  }
  const primary = kind === "primary";
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      style={({ pressed }) => [
        {
          minHeight: big ? 56 : 48,
          borderRadius: radius.m,
          paddingHorizontal: space.xl,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          gap: space.s,
          backgroundColor: primary ? c.ink : "transparent",
          borderWidth: primary ? 0 : 1,
          borderColor: c.line2,
          opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
          transform: [{ scale: pressed && !disabled ? 0.98 : 1 }],
        },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={primary ? c.onInk : c.ink} /> : null}
      <T weight="bold" size={big ? 17 : 16} color={primary ? c.onInk : c.ink} center>{label}</T>
    </Pressable>
  );
}

export function Label({ children }: { children: ReactNode }) {
  const c = useC();
  return <T size={13} weight="bold" color={c.ink2}>{children}</T>;
}

export function Field(props: TextInputProps & { label: string; hint?: string; counter?: { n: number; max: number } }) {
  const c = useC();
  const { label, hint, counter, style, multiline, ...rest } = props;
  const over = counter && counter.n > counter.max;
  return (
    <View style={{ gap: 6, marginTop: space.l }}>
      <Label>{label}</Label>
      <TextInput
        placeholderTextColor={c.ink3}
        multiline={multiline}
        textAlignVertical={multiline ? "top" : "center"}
        style={[
          {
            fontFamily: font.regular,
            fontSize: 16,
            lineHeight: 24,
            color: c.ink,
            textAlign: "right",
            writingDirection: "rtl",
            minHeight: multiline ? 130 : 48,
            paddingHorizontal: 14,
            paddingVertical: 12,
            borderWidth: 1,
            borderColor: c.line2,
            borderRadius: radius.s,
            backgroundColor: c.panel,
          },
          style,
        ]}
        {...rest}
      />
      {hint ? <T size={13} color={c.ink3}>{hint}</T> : null}
      {counter ? (
        <T size={13} weight={over ? "bold" : "regular"} color={over ? c.brick : c.ink3} style={{ textAlign: "right" }} ltr>
          {`${counter.n} / ${counter.max}`}
        </T>
      ) : null}
    </View>
  );
}

/** Two-option segmented control. */
export function Seg<K extends string>({ value, options, onChange }: {
  value: K; options: [K, string][]; onChange: (k: K) => void;
}) {
  const c = useC();
  return (
    <View style={{ flexDirection: "row", gap: 4, backgroundColor: c.panel2, borderRadius: radius.m, padding: 4, marginTop: space.s }}>
      {options.map(([k, label]) => {
        const on = value === k;
        return (
          <Pressable key={k} onPress={() => onChange(k)} accessibilityRole="radio" accessibilityState={{ selected: on }}
            style={{ flex: 1, minHeight: 44, borderRadius: 9, alignItems: "center", justifyContent: "center",
              backgroundColor: on ? c.panel : "transparent", elevation: on ? 1 : 0 }}>
            <T weight="bold" size={15} color={on ? c.ink : c.ink2} center>{label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Network mark: simple, recognisable, not the official logos. */
export function PlatformMark({ p, size = 18 }: { p: "yt" | "ig" | "tt"; size?: number }) {
  const c = useC();
  if (p === "yt") {
    return (
      <View style={{ width: size, height: size * 0.72, borderRadius: size * 0.22, backgroundColor: "#e62117", alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: 0, height: 0, borderTopWidth: size * 0.16, borderBottomWidth: size * 0.16, borderLeftWidth: size * 0.26,
          borderTopColor: "transparent", borderBottomColor: "transparent", borderLeftColor: "#fff", marginLeft: size * 0.06 }} />
      </View>
    );
  }
  if (p === "ig") {
    return (
      <View style={{ width: size, height: size, borderRadius: size * 0.3, borderWidth: 2, borderColor: "#d6336c", alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: size * 0.42, height: size * 0.42, borderRadius: size, borderWidth: 2, borderColor: "#d6336c" }} />
      </View>
    );
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}>
      <T size={size * 0.6} weight="black" color={c.onInk} center style={{ lineHeight: size * 0.8 }} ltr>♪</T>
    </View>
  );
}

export const PF_NAME = { yt: "יוטיוב", ig: "אינסטגרם", tt: "טיקטוק" } as const;

export const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
});

const pad = (n: number) => String(n).padStart(2, "0");
export const fmtDate = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
export const fmtTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const fmtSize = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.round(b / 1e6)} MB`);
export const MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
