import React from "react";
import { Text, View } from "react-native";

import { createStyles } from "@/theme/theme";
import { spacing, type } from "@/theme/tokens";

type SectionTitleProps = {
  children: React.ReactNode;
  // "kicker" is the smaller group label (month headers, list and form sections).
  variant?: "heading" | "kicker";
  action?: React.ReactNode;
};

export function SectionTitle({ children, variant = "heading", action }: SectionTitleProps) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Text style={variant === "kicker" ? styles.kicker : styles.heading}>{children}</Text>
      {action}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  heading: {
    ...type.title,
    fontSize: 21,
    lineHeight: 27,
    color: colors.foreground,
    flexShrink: 1,
  },
  kicker: {
    ...type.subhead,
    color: colors.foreground,
    flexShrink: 1,
  },
}));
