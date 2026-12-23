import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "@/components/ui/icons";
import { createStyles, useColors } from "@/theme/theme";
import { spacing, type } from "@/theme/tokens";

type DetailRowProps = {
  label: string;
  value: string;
  icon?: IconName;
  mono?: boolean;
  divider?: boolean;
  // How many lines the value may take before it's cut; 0 never cuts it.
  valueLines?: number;
};

export function DetailRow({ label, value, icon, mono = false, divider = true, valueLines = mono ? 1 : 4 }: DetailRowProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={[styles.row, divider && styles.divided]}>
      <View style={styles.labelWrap}>
        {icon ? <Icon name={icon} size={15} color={colors.textSecondary} /> : null}
        <Text style={styles.label}>{label}</Text>
      </View>
      <Text style={[styles.value, mono && styles.mono]} numberOfLines={valueLines} ellipsizeMode={mono ? "middle" : "tail"}>
        {value}
      </Text>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.lg,
    paddingVertical: spacing.lg,
  },
  divided: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
  },
  labelWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  label: {
    ...type.body,
    color: colors.textSecondary,
  },
  value: {
    ...type.body,
    flexShrink: 1,
    textAlign: "right",
    color: colors.foreground,
  },
  mono: {
    ...type.mono,
    color: colors.foreground,
  },
}));
