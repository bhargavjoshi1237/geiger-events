import React from "react";
import { Text, View } from "react-native";

import { createStyles } from "@/theme/theme";
import { spacing, type } from "@/theme/tokens";

type ScreenTitleProps = {
  title: string;
  eyebrow?: string;
  right?: React.ReactNode;
};

// The large tab-root title. Pushed screens use ScreenHeader instead.
export function ScreenTitle({ title, eyebrow, right }: ScreenTitleProps) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <View style={styles.stack}>
        {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
      </View>
      {right ? <View style={styles.actions}>{right}</View> : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },
  stack: {
    flex: 1,
    minWidth: 0,
  },
  eyebrow: {
    ...type.body,
    fontSize: 14,
    lineHeight: 19,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  title: {
    ...type.display,
    color: colors.foreground,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
}));
