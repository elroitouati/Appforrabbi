import { useColorScheme } from "react-native";

// Same tokens as the approved prototype (design/prototype.html): stone ground, white panels,
// ink for primary actions, brick for money and attention.
const light = {
  bg: "#e7e4df",
  panel: "#ffffff",
  panel2: "#f4f2ee",
  line: "rgba(21,19,15,0.12)",
  line2: "rgba(21,19,15,0.22)",
  ink: "#15130f",
  ink2: "rgba(21,19,15,0.68)",
  ink3: "rgba(21,19,15,0.50)",
  brick: "#b8321b",
  brickSoft: "rgba(184,50,27,0.09)",
  onInk: "#ffffff",
  ok: "#2f6b3a",
};
const dark: typeof light = {
  bg: "#171513",
  panel: "#211e1b",
  panel2: "#2a2622",
  line: "rgba(236,232,226,0.12)",
  line2: "rgba(236,232,226,0.22)",
  ink: "#ece8e2",
  ink2: "rgba(236,232,226,0.70)",
  ink3: "rgba(236,232,226,0.50)",
  brick: "#e5694f",
  brickSoft: "rgba(229,105,79,0.14)",
  onInk: "#15130f",
  ok: "#7fbf86",
};
export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === "dark" ? dark : light;
}

export const font = {
  regular: "Heebo_400Regular",
  medium: "Heebo_500Medium",
  bold: "Heebo_700Bold",
  black: "Heebo_800ExtraBold",
};

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 24, xxxl: 32 };
export const radius = { s: 8, m: 12, l: 18, pill: 999 };
