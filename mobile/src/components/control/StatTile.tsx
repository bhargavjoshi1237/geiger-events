import React from "react";
import { Text, View } from "react-native";

import { createStyles } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";

type Props = { label: string; value: string; hint?: string };

// One figure in a row of figures; rows wrap them in a flex row so each tile takes an equal share.
export function StatTile({ label, value, hint }: Props) {
  const styles = useStyles();
  return (
    <View style={styles.tile} accessible accessibilityLabel={`${label}: ${value}${hint ? `, ${hint}` : ""}`}>
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {hint ? (
        <Text style={styles.hint} numberOfLines={1}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  tile: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSubtle,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md + 2,
    gap: 4,
  },
  label: {
    ...type.micro,
    color: colors.textSecondary,
  },
  value: {
    ...type.figureSmall,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  hint: {
    ...type.caption,
    fontSize: 11,
    lineHeight: 14,
    color: colors.textSecondary,
  },
}));
