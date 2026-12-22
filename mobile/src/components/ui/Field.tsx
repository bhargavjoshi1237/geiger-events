import React from "react";
import { Text, View } from "react-native";

import { createStyles } from "@/theme/theme";
import { spacing, type } from "@/theme/tokens";

type FieldProps = {
  label: string;
  hint?: string;
  children: React.ReactNode;
};

export function Field({ label, hint, children }: FieldProps) {
  const styles = useStyles();
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  field: {
    gap: spacing.sm,
  },
  label: {
    ...type.label,
    color: colors.foreground,
  },
  hint: {
    ...type.caption,
    color: colors.textSecondary,
  },
}));
