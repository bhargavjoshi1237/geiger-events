import { Image } from "expo-image";
import React from "react";
import { StyleSheet, View } from "react-native";

import { BrandMark } from "@/components/BrandMark";
import { createStyles, useColors } from "@/theme/theme";
import { radius } from "@/theme/tokens";

type EventCoverProps = {
  uri?: string | null;
  name?: string | null;
  height: number;
  radius?: number;
};

export function EventCover({ uri, name, height, radius: round = radius.lg }: EventCoverProps) {
  const styles = useStyles();
  const colors = useColors();
  if (uri) {
    return (
      <View style={[styles.frame, { height, borderRadius: round }]}>
        <Image source={{ uri }} contentFit="cover" transition={200} style={StyleSheet.absoluteFill} />
      </View>
    );
  }

  // No artwork yet: a plain dark slab with the mark, so white titles over it stay readable in both themes.
  return (
    <View style={[styles.frame, styles.fallback, { height, borderRadius: round }]} accessible accessibilityLabel={name || "Event"}>
      <BrandMark size={Math.round(Math.min(height * 0.4, 88))} color={colors.onMedia} />
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  frame: {
    width: "100%",
    overflow: "hidden",
    backgroundColor: colors.media,
  },
  fallback: {
    alignItems: "center",
    justifyContent: "center",
  },
}));
