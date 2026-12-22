import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Icon } from "@/components/ui/icons";
import { tapFeedback } from "@/lib/haptics";
import type { Tone } from "@/lib/status";
import { useColors } from "@/theme/theme";
import { radius, spacing, type, type Colors } from "@/theme/tokens";

const TINT: Record<Tone, keyof Colors> = {
  success: "success",
  danger: "danger",
  info: "info",
  warning: "warning",
  neutral: "mutedForeground",
};

type Props = {
  label: string;
  tone: Tone;
  // Without onPress it reads as a plain status capsule (the role can't change it).
  onPress?: () => void;
  accessibilityLabel?: string;
};

// A status capsule that opens a picker: tinted dot, label and an up-down chevron.
export function StatusButton({ label, tone, onPress, accessibilityLabel }: Props) {
  const colors = useColors();
  const tint = colors[TINT[tone]];
  const body = (
    <>
      <View style={[styles.dot, { backgroundColor: tint }]} />
      <Text style={[styles.label, { color: tint }]} numberOfLines={1}>
        {label}
      </Text>
      {onPress ? <Icon name="chevrons-up-down" size={13} color={tint} /> : null}
    </>
  );
  const frame = [styles.capsule, { backgroundColor: `${tint}1A` }];
  if (!onPress) return <View style={frame}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `Status: ${label}. Change`}
      hitSlop={8}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={({ pressed }) => [frame, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  capsule: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing.xs + 2,
    borderRadius: radius.pill,
    paddingVertical: 6,
    paddingHorizontal: spacing.md - 2,
  },
  pressed: {
    opacity: 0.7,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  label: {
    ...type.captionStrong,
  },
});
