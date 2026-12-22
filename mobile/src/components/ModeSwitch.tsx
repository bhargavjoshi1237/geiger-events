import React from "react";
import { Pressable, Text, View } from "react-native";

import { Icon, type IconName } from "@/components/ui/icons";
import { selectionFeedback } from "@/lib/haptics";
import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";

export type ModeOption = {
  icon: IconName;
  title: string;
  detail: string;
  // The mode you're in has no onPress; the other one switches (or signs in) when tapped.
  onPress?: () => void;
};

type Props = { attendee: ModeOption; control: ModeOption; active: "attendee" | "control" };

// The two halves of the app side by side, so switching reads as a choice rather than a buried link.
export function ModeSwitch({ attendee, control, active }: Props) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <ModeTile option={attendee} active={active === "attendee"} />
      <ModeTile option={control} active={active === "control"} />
    </View>
  );
}

function ModeTile({ option, active }: { option: ModeOption; active: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const content = (
    <>
      <View style={styles.top}>
        <Icon name={option.icon} size={24} />
        {active ? (
          <View style={styles.current}>
            <Icon name="check" size={14} />
            <Text style={styles.currentText}>In use</Text>
          </View>
        ) : (
          <Icon name="arrow-left-right" size={16} color={colors.textTertiary} />
        )}
      </View>
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>
          {option.title}
        </Text>
        <Text style={styles.detail} numberOfLines={2}>
          {option.detail}
        </Text>
      </View>
    </>
  );

  if (active || !option.onPress) {
    return (
      <View style={[styles.tile, active && styles.tileActive]} accessible accessibilityLabel={`${option.title}, ${active ? "in use" : option.detail}`}>
        {content}
      </View>
    );
  }
  const onPress = option.onPress;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${option.title}. ${option.detail}`}
      onPress={() => {
        selectionFeedback();
        onPress();
      }}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

const useStyles = createStyles((colors) => ({
  row: {
    flexDirection: "row",
    gap: spacing.md,
  },
  tile: {
    flex: 1,
    minWidth: 0,
    minHeight: 128,
    justifyContent: "space-between",
    gap: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  tileActive: {
    borderColor: colors.foreground,
  },
  pressed: {
    opacity: 0.7,
  },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  current: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  currentText: {
    ...type.captionStrong,
    color: colors.foreground,
  },
  text: {
    gap: 2,
  },
  title: {
    ...type.subhead,
    color: colors.foreground,
  },
  detail: {
    ...type.caption,
    color: colors.textSecondary,
  },
}));
