import React from "react";
import { Pressable, ScrollView, Text } from "react-native";

import { selectionFeedback } from "@/lib/haptics";
import { createStyles } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";

export type FilterChip = { value: string; label: string; count?: number | null };

type FilterChipsProps = {
  options: FilterChip[];
  value: string;
  onChange: (value: string) => void;
};

export function FilterChips({ options, value, onChange }: FilterChipsProps) {
  const styles = useStyles();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      keyboardShouldPersistTaps="handled"
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={o.count ? `${o.label}, ${o.count}` : o.label}
            hitSlop={6}
            onPress={() => {
              selectionFeedback();
              if (!active) onChange(o.value);
            }}
            style={({ pressed }) => [
              styles.chip,
              active ? styles.chipActive : styles.chipIdle,
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.label, active ? styles.labelActive : styles.labelIdle]}>
              {o.label}
              {o.count ? ` ${o.count}` : ""}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const useStyles = createStyles((colors) => ({
  row: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingRight: spacing.gutter,
  },
  chip: {
    height: 36,
    justifyContent: "center",
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipIdle: {
    borderColor: colors.borderStrong,
  },
  pressed: {
    opacity: 0.7,
  },
  label: {
    ...type.label,
  },
  labelActive: {
    color: colors.primaryForeground,
  },
  labelIdle: {
    color: colors.foreground,
  },
}));
