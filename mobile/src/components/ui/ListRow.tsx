import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Icon } from "@/components/ui/icons";
import { tapFeedback } from "@/lib/haptics";
import { createStyles, useColors } from "@/theme/theme";
import { spacing, type } from "@/theme/tokens";

type ListRowProps = {
  leading?: React.ReactNode;
  title: string;
  subtitle?: string;
  // How many lines the subtitle may take before it's cut; 0 never cuts it.
  subtitleLines?: number;
  trailing?: React.ReactNode;
  onPress?: () => void;
  // Rows that navigate show one by default; pass false for rows that act in place, like Sign out.
  chevron?: boolean;
  divider?: boolean;
};

export function ListRow({
  leading,
  title,
  subtitle,
  subtitleLines = 2,
  trailing,
  onPress,
  chevron,
  divider = true,
}: ListRowProps) {
  const styles = useStyles();
  const colors = useColors();
  const pressable = typeof onPress === "function";
  const showChevron = chevron ?? pressable;

  const body = (
    <>
      {leading}
      <View style={styles.stack}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={subtitleLines}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {showChevron ? (
        <Icon name="chevron-right" size={20} color={colors.foreground} />
      ) : null}
    </>
  );

  if (pressable) {
    return (
      <View style={[styles.container, !divider && styles.noDivider]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
          onPress={() => {
            tapFeedback();
            onPress();
          }}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          {body}
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.container, !divider && styles.noDivider]}>
      <View style={styles.row}>{body}</View>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  container: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
  },
  noDivider: {
    borderBottomWidth: 0,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    paddingVertical: 17,
  },
  pressed: {
    opacity: 0.6,
  },
  stack: {
    flex: 1,
    gap: 3,
  },
  title: {
    ...type.subhead,
    color: colors.foreground,
  },
  subtitle: {
    ...type.body,
    fontSize: 14,
    lineHeight: 19,
    color: colors.textSecondary,
  },
}));
