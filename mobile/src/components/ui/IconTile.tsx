import React from "react";
import { View } from "react-native";

import { Icon, type IconName } from "@/components/ui/icons";
import { createStyles, useColors } from "@/theme/theme";
import { radius, type Colors } from "@/theme/tokens";

type IconTileTone = "neutral" | "success" | "danger" | "warning" | "info" | "outline";

type IconTileProps = {
  icon: IconName;
  size?: number;
  tone?: IconTileTone;
};

const TINTS: Record<IconTileTone, keyof Colors> = {
  neutral: "foreground",
  success: "success",
  danger: "danger",
  warning: "warning",
  info: "info",
  outline: "textTertiary",
};

// In rows the glyph stands bare, so the text carries the row; from 44pt up it sits in a soft tile and works as artwork.
export function IconTile({ icon, size = 40, tone = "neutral" }: IconTileProps) {
  const styles = useStyles();
  const colors = useColors();
  const tint = colors[TINTS[tone]];
  if (size < 44) {
    return (
      <View style={styles.bare}>
        <Icon name={icon} size={22} color={tint} />
      </View>
    );
  }
  return (
    <View
      style={[
        styles.tile,
        { width: size, height: size },
        tone !== "neutral" && tone !== "outline" && { backgroundColor: `${tint}1A` },
      ]}
    >
      <Icon name={icon} size={Math.round(size * 0.44)} color={tint} />
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  bare: {
    width: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  tile: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    backgroundColor: colors.surfaceCard,
  },
}));
