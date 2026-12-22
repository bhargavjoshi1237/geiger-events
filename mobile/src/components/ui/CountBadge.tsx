import React from "react";
import { Text, View } from "react-native";

import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing, type, type Colors } from "@/theme/tokens";

type Tone = "neutral" | "success" | "warning" | "info" | "danger";

const TINT: Record<Tone, keyof Colors> = {
  neutral: "foreground",
  success: "success",
  warning: "warning",
  info: "info",
  danger: "danger",
};

// A small count in a tinted capsule: pending approvals, unread threads, items waiting.
export function CountBadge({ value, tone = "neutral" }: { value: string | number; tone?: Tone }) {
  const styles = useStyles();
  const colors = useColors();
  const tint = colors[TINT[tone]];
  return (
    <View style={[styles.badge, tone !== "neutral" && { backgroundColor: `${tint}1A` }]}>
      <Text style={[styles.text, { color: tint }]}>{value}</Text>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  badge: {
    minWidth: 24,
    alignItems: "center",
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceActive,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  text: {
    ...type.captionStrong,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ["tabular-nums"],
  },
}));
