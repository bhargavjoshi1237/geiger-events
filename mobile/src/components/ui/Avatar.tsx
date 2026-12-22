import React from "react";
import { Text, View } from "react-native";

import { initials } from "@/lib/format";
import { createStyles } from "@/theme/theme";
import { fonts, radius } from "@/theme/tokens";

type AvatarProps = {
  name?: string | null;
  email?: string | null;
  size?: number;
  // "square" is the rounded tile the inbox and thread headers use.
  shape?: "circle" | "square";
  inverted?: boolean;
};

export function Avatar({ name, email, size = 40, shape = "circle", inverted = false }: AvatarProps) {
  const styles = useStyles();
  return (
    <View
      style={[
        styles.tile,
        inverted && styles.inverted,
        {
          width: size,
          height: size,
          borderRadius: shape === "circle" ? size / 2 : radius.md,
        },
      ]}
    >
      <Text
        style={[
          styles.initial,
          inverted && styles.initialInverted,
          { fontSize: Math.round(size * 0.34) },
        ]}
      >
        {initials(name, email)}
      </Text>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  tile: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceHover,
  },
  inverted: {
    backgroundColor: colors.foreground,
  },
  initial: {
    fontFamily: fonts.medium,
    color: colors.foreground,
  },
  initialInverted: {
    color: colors.primaryForeground,
  },
}));
