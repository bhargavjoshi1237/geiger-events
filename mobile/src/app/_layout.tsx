import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { Splash } from "@/components/Splash";
import { ToastProvider } from "@/components/ui/Toast";
import { configureNotificationHandler } from "@/lib/push";
import { useOtaUpdates } from "@/lib/updates";
import { useNotificationRouting } from "@/lib/use_notification_routing";
import { PortalDataProvider } from "@/state/data";
import { AppConfigProvider } from "@/state/app_config";
import { ControlProvider, useControl } from "@/state/control";
import { LivePlayerProvider } from "@/state/live_player";
import { SessionProvider, useSession } from "@/state/session";
import { NavHistoryRecorder } from "@/lib/nav_history";
import { useAppFonts } from "@/theme/load_fonts";
import { ThemeProvider, ThemeScope, useColors, useTheme } from "@/theme/theme";

SplashScreen.preventAutoHideAsync();
configureNotificationHandler();

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ThemeProvider>
          <ToastProvider>
            <SessionProvider>
              <ControlProvider>
                <AppConfigProvider>
                  <PortalDataProvider>
                    <LivePlayerProvider>
                      <RootNavigator />
                    </LivePlayerProvider>
                  </PortalDataProvider>
                </AppConfigProvider>
              </ControlProvider>
            </SessionProvider>
          </ToastProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function RootNavigator() {
  const colors = useColors();
  const { scheme } = useTheme();
  const { status } = useSession();
  const { teamStatus, modeReady } = useControl();
  const fontsReady = useAppFonts();
  const sessionsReady = status !== "loading" && teamStatus !== "loading" && modeReady;
  const [splashDone, setSplashDone] = useState(false);
  useNotificationRouting();
  useOtaUpdates();

  useEffect(() => {
    void SplashScreen.hideAsync();
  }, []);

  return (
    <>
      <StatusBar style={scheme === "dark" || !splashDone ? "light" : "dark"} />
      <NavHistoryRecorder />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          animation: "fade",
        }}
      >
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(app)" />
        <Stack.Screen name="control" />
        <Stack.Screen name="team-sign-in" options={{ animation: "slide_from_bottom" }} />
        <Stack.Screen name="pass/[id]" options={{ animation: "fade_from_bottom" }} />
      </Stack>
      {!splashDone ? (
        // The native splash is dark in both themes, so its hand-off is too.
        <ThemeScope scheme="dark">
          <Splash ready={sessionsReady && fontsReady} onFinish={() => setSplashDone(true)} />
        </ThemeScope>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
