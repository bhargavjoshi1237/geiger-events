import React from "react";
import { Text, View } from "react-native";

import { Icon, type IconName } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { createStyles, useColors } from "@/theme/theme";
import { spacing, type } from "@/theme/tokens";

type EmptyStateProps = {
  icon: IconName;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function EmptyState({ icon, title, message, actionLabel, onAction }: EmptyStateProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.container}>
      <Icon name={icon} size={34} color={colors.foreground} strokeWidth={1.5} />
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      {actionLabel && onAction ? (
        <View style={styles.action}>
          <Button title={actionLabel} onPress={onAction} variant="secondary" />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  container: {
    alignItems: "center",
    paddingVertical: spacing.xxl + spacing.lg,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  title: {
    ...type.heading,
    color: colors.foreground,
    textAlign: "center",
    marginTop: spacing.md,
  },
  message: {
    ...type.body,
    color: colors.textSecondary,
    textAlign: "center",
    maxWidth: 300,
  },
  action: {
    marginTop: spacing.lg,
  },
}));
