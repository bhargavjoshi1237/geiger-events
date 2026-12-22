import React from "react";
import { Pressable, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { Icon, type IconName } from "@/components/ui/icons";
import { tapFeedback } from "@/lib/haptics";
import { createStyles, useColors } from "@/theme/theme";
import { radius } from "@/theme/tokens";

type IconButtonVariant = "outline" | "solid" | "plain" | "primary";
type IconButtonShape = "circle" | "square";

type IconButtonProps = {
  icon: IconName;
  label: string;
  onPress: () => void;
  variant?: IconButtonVariant;
  shape?: IconButtonShape;
  size?: number;
  iconSize?: number;
  badge?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function IconButton({
  icon,
  label,
  onPress,
  variant = "outline",
  shape = "circle",
  size = 44,
  iconSize = 20,
  badge = false,
  style,
}: IconButtonProps) {
  const styles = useStyles();
  const colors = useColors();
  const tint = variant === "primary" ? colors.primaryForeground : colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={size < 44 ? 8 : 0}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={({ pressed }) => [
        styles.base,
        { width: size, height: size, borderRadius: shape === "circle" ? size / 2 : radius.md },
        variant === "outline" && styles.outline,
        variant === "solid" && styles.solid,
        variant === "primary" && styles.primary,
        pressed && styles.pressed,
        style,
      ]}
    >
      <Icon name={icon} size={iconSize} color={tint} />
      {badge ? <View style={styles.badge} /> : null}
    </Pressable>
  );
}

const useStyles = createStyles((colors) => ({
  base: {
    alignItems: "center",
    justifyContent: "center",
  },
  outline: {
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
  },
  solid: {
    backgroundColor: colors.surfaceCard,
  },
  primary: {
    backgroundColor: colors.primary,
  },
  pressed: {
    opacity: 0.65,
  },
  badge: {
    position: "absolute",
    top: 9,
    right: 11,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.danger,
    borderWidth: 2,
    borderColor: colors.background,
  },
}));
