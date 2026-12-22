import React from "react";
import { KeyboardAvoidingView, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ScreenHeader } from "@/components/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { createStyles } from "@/theme/theme";
import { spacing } from "@/theme/tokens";

type Props = {
  title: string;
  saving?: boolean;
  dirty?: boolean;
  onSave?: () => void;
  // Drawn full-bleed behind the header and the top of the form, e.g. a CoverWash of the banner.
  backdrop?: React.ReactNode;
  children: React.ReactNode;
};

// A pushed form with Save in the header; no tab bar sits under Control's pushed screens, so the keyboard gets the room.
export function FormFrame({ title, saving = false, dirty = false, onSave, backdrop, children }: Props) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={[styles.root, { paddingTop: insets.top }]} behavior="padding">
      {backdrop ? (
        <View pointerEvents="none" style={styles.backdrop}>
          {backdrop}
        </View>
      ) : null}
      <ScreenHeader
        inset
        title={title}
        right={onSave ? <Button title="Save" size="sm" onPress={onSave} loading={saving} disabled={!dirty || saving} /> : undefined}
      />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + spacing.xxl }]} keyboardShouldPersistTaps="handled">
        <View style={styles.stack}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = createStyles((colors) => ({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  scroll: {
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.md,
  },
  stack: {
    gap: spacing.xl,
  },
}));
