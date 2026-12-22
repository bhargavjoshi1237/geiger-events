import React from "react";
import { ActivityIndicator, Pressable, Text } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { Icon, type IconName } from "@/components/ui/icons";
import { selectionFeedback } from "@/lib/haptics";
import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing, spring, type, type Colors } from "@/theme/tokens";

type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "destructive"
  | "destructiveGhost"
  | "paper";
type ButtonSize = "sm" | "md";

type ButtonProps = {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  iconPosition?: "leading" | "trailing";
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
};

const VARIANT_TEXT: Record<ButtonVariant, keyof Colors> = {
  primary: "primaryForeground",
  secondary: "foreground",
  ghost: "foreground",
  destructive: "onDestructive",
  destructiveGhost: "danger",
  paper: "paper",
};

const VARIANT_BG: Partial<Record<ButtonVariant, keyof Colors>> = {
  primary: "primary",
  destructive: "destructive",
  paper: "paperForeground",
};

export function Button({
  title,
  onPress,
  variant = "primary",
  size = "md",
  icon,
  iconPosition = "leading",
  loading = false,
  disabled = false,
  fullWidth = false,
}: ButtonProps) {
  const styles = useStyles();
  const colors = useColors();
  const blocked = loading || disabled;
  // Loading keeps the full colour, so only a button that can't be used goes grey.
  const greyed = disabled && !loading;
  const fill = VARIANT_BG[variant];
  const outlined = !fill && variant !== "ghost";
  const tint = greyed ? colors.textTertiary : colors[VARIANT_TEXT[variant]];
  const iconSize = size === "sm" ? 16 : 18;
  const scaleRef = useSharedValue(1);
  const pressIn = () => {
    scaleRef.value = withSpring(0.97, spring);
  };
  const pressOut = () => {
    scaleRef.value = withSpring(1, spring);
  };
  const animStyle = useAnimatedStyle(() => ({ transform: [{ scale: scaleRef.value }] }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: blocked, busy: loading }}
      disabled={blocked}
      onPressIn={pressIn}
      onPressOut={pressOut}
      onPress={() => {
        selectionFeedback();
        onPress?.();
      }}
      // The small button gets a 44pt touch target.
      hitSlop={size === "sm" ? 4 : undefined}
      style={[styles.wrap, fullWidth && styles.fullWidth]}
    >
      <Animated.View
        style={[
          styles.button,
          size === "sm" && styles.sm,
          fill ? { backgroundColor: greyed ? colors.surfaceHover : colors[fill] } : null,
          outlined && styles.outlined,
          outlined && greyed && styles.outlinedGreyed,
          animStyle,
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={tint} accessibilityLabel="Loading" />
        ) : (
          <>
            {icon && iconPosition === "leading" ? <Icon name={icon} size={iconSize} color={tint} /> : null}
            <Text style={[styles.label, size === "sm" && styles.labelSm, { color: tint }]} numberOfLines={1}>
              {title}
            </Text>
            {icon && iconPosition === "trailing" ? <Icon name={icon} size={iconSize} color={tint} /> : null}
          </>
        )}
      </Animated.View>
    </Pressable>
  );
}

const useStyles = createStyles((colors) => ({
  wrap: {
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  fullWidth: {
    alignSelf: "stretch",
  },
  button: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xl,
  },
  sm: {
    height: 38,
    paddingHorizontal: 18,
  },
  outlined: {
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
  },
  outlinedGreyed: {
    borderColor: colors.border,
  },
  label: {
    ...type.subhead,
    flexShrink: 1,
  },
  labelSm: {
    ...type.labelStrong,
  },
}));
