import React from "react";
import { Text, View } from "react-native";

import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing, type, type Colors } from "@/theme/tokens";

type PillTone = "success" | "danger" | "info" | "warning" | "neutral";
type PillVariant = "tint" | "outline";

type PillProps = {
  label: string;
  tone: PillTone;
  variant?: PillVariant;
  dot?: boolean;
};

const TONES: Record<PillTone, keyof Colors> = {
  success: "success",
  danger: "danger",
  info: "info",
  warning: "warning",
  neutral: "mutedForeground",
};

// "tint" is the status badge on cards; "outline" is the quieter row-trailing badge in lists.
export function Pill({ label, tone, variant = "tint", dot = true }: PillProps) {
  const styles = useStyles();
  const colors = useColors();
  const tint = colors[TONES[tone]];
  const outline = variant === "outline";
  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: outline ? colors.surfaceCard : `${tint}1A` },
      ]}
    >
      {dot ? <View style={[styles.dot, { backgroundColor: tint }]} /> : null}
      <Text
        style={[styles.label, { color: outline ? colors.mutedForeground : tint }]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
    borderRadius: radius.pill,
    paddingVertical: 4,
    paddingHorizontal: spacing.sm + 2,
    alignSelf: "flex-start",
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  label: {
    ...type.micro,
  },
}));
