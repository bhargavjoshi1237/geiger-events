import * as SecureStore from "expo-secure-store";
import * as SystemUI from "expo-system-ui";
import React, { createContext, use, useEffect, useState } from "react";
import { Appearance, StyleSheet } from "react-native";

import { darkColors, lightColors, type Colors } from "@/theme/tokens";

export type Scheme = "light" | "dark";

const STORE_KEY = "geiger_theme";
const PALETTES: Record<Scheme, Colors> = { light: lightColors, dark: darkColors };

const SchemeContext = createContext<Scheme>("light");
const SetSchemeContext = createContext<(next: Scheme) => void>(() => undefined);

// Read synchronously so the first frame is already in the saved theme.
function savedScheme(): Scheme {
  try {
    return SecureStore.getItem(STORE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [scheme, setScheme] = useState<Scheme>(savedScheme);

  useEffect(() => {
    // Alerts, keyboards and the window behind the app follow the same theme.
    Appearance.setColorScheme(scheme);
    void SystemUI.setBackgroundColorAsync(PALETTES[scheme].background).catch(() => undefined);
  }, [scheme]);

  const choose = (next: Scheme) => {
    setScheme(next);
    void SecureStore.setItemAsync(STORE_KEY, next).catch(() => undefined);
  };

  return (
    <SetSchemeContext value={choose}>
      <SchemeContext value={scheme}>{children}</SchemeContext>
    </SetSchemeContext>
  );
}

// Forces one theme on a subtree, e.g. the white pass or the dark screen behind it.
export function ThemeScope({ scheme, children }: { scheme: Scheme; children: React.ReactNode }) {
  return <SchemeContext value={scheme}>{children}</SchemeContext>;
}

export function useTheme() {
  return { scheme: use(SchemeContext), setScheme: use(SetSchemeContext) };
}

export function useColors(): Colors {
  return PALETTES[use(SchemeContext)];
}

// StyleSheet.create for both themes: declare it at module level, then call the hook it returns inside the component.
export function createStyles<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(
  build: (colors: Colors) => T & StyleSheet.NamedStyles<any>,
): () => T {
  const sheets: Record<Scheme, T> = {
    light: StyleSheet.create(build(lightColors)) as T,
    dark: StyleSheet.create(build(darkColors)) as T,
  };
  return () => sheets[use(SchemeContext)];
}
