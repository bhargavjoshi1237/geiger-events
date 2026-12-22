import React from "react";
import { View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { useColors } from "@/theme/theme";

type LiveDotProps = {
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
};

export function LiveDot({ size = 7, color, style }: LiveDotProps) {
  const colors = useColors();
  return <View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: color ?? colors.success }, style]} />;
}
