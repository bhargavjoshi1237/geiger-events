import React, { use } from "react";
import { KeyboardAvoidingView, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TabBarContext, TAB_BAR_CLEARANCE } from "@/components/TabBar";
import { createStyles } from "@/theme/theme";
import { spacing } from "@/theme/tokens";

type ScreenProps = {
  children: React.ReactNode;
  scroll?: boolean;
  header?: React.ReactNode;
  padded?: boolean;
  onScroll?: (y: number) => void;
  // Drawn full-bleed behind the top of the content and scrolls with it (cover washes on detail screens).
  backdrop?: React.ReactNode;
};

export function Screen({
  children,
  scroll = false,
  header,
  padded = true,
  onScroll,
  backdrop,
}: ScreenProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const padStyle = padded ? styles.padded : null;
  const topPad = { paddingTop: insets.top + spacing.md };
  // Pushed Control screens have no tab bar under them, so they only need to clear the system bar.
  const underTabs = use(TabBarContext);
  const bottomPad = { paddingBottom: insets.bottom + (underTabs ? TAB_BAR_CLEARANCE : spacing.xl) };

  if (scroll) {
    return (
      <KeyboardAvoidingView behavior="padding" style={styles.root}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[padStyle, topPad, bottomPad]}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={
            onScroll
              ? (e) => onScroll(e.nativeEvent.contentOffset.y)
              : undefined
          }
        >
          {backdrop ? (
            <View pointerEvents="none" style={styles.backdrop}>
              {backdrop}
            </View>
          ) : null}
          {header}
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  return (
    <View style={[styles.root, padStyle, topPad, bottomPad]}>
      {header}
      {children}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  padded: {
    paddingHorizontal: spacing.gutter,
  },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
}));
