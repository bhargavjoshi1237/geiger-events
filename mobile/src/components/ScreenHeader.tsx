import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Icon } from "@/components/ui/icons";
import { tapFeedback } from "@/lib/haptics";
import { goBack } from "@/lib/nav_history";
import { createStyles, useColors } from "@/theme/theme";
import { spacing, type } from "@/theme/tokens";

type ScreenHeaderProps = {
  title: string;
  subtitle?: string;
  leading?: React.ReactNode;
  right?: React.ReactNode;
  onBack?: () => void;
  bordered?: boolean;
  // For screens whose frame has no side padding of its own.
  inset?: boolean;
};

// The nav bar for pushed screens: 44pt back target, compact title, optional trailing actions.
export function ScreenHeader({
  title,
  subtitle,
  leading,
  right,
  onBack,
  bordered = false,
  inset = false,
}: ScreenHeaderProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={[styles.header, bordered && styles.bordered, inset && styles.inset]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() => {
          tapFeedback();
          if (onBack) onBack();
          else goBack();
        }}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
      >
        <Icon name="chevron-left" size={26} color={colors.foreground} />
      </Pressable>
      {leading}
      <View style={styles.stack}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.actions}>{right}</View> : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  header: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  bordered: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
  },
  inset: {
    paddingHorizontal: spacing.gutter,
  },
  back: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -spacing.md,
  },
  pressed: {
    opacity: 0.6,
  },
  stack: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    // Optical: text ink sits high in its line box next to the geometric chevron.
    paddingTop: 2,
  },
  title: {
    ...type.heading,
    color: colors.foreground,
  },
  subtitle: {
    ...type.caption,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
}));
