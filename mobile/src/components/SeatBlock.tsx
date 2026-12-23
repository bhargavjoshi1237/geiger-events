import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { seatSections } from "@/lib/seats";
import { createStyles } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";
import type { Seat } from "@/types/portal";

// How much text the three columns hold on a 320pt phone, measured in Geist; anything longer stacks and wraps instead.
const COLUMN_CHARS = 12;
const LARGE_CHARS = 11;
const LARGE_SECTION_CHARS = 5;

type SeatBlockProps = {
  seats?: Seat[];
  // Drops the soft fill, for a panel that already has one.
  plain?: boolean;
};

const seatWord = (count: number) => (count > 1 ? "Seats" : "Seat");

// Where to sit, readable at arm's length in the dark: big columns for one row, a line per row for anything longer. Text wraps, never cuts.
export function SeatBlock({ seats, plain = false }: SeatBlockProps) {
  const styles = useStyles();
  const sections = seatSections(seats);
  if (!sections.length) return null;

  const single = sections.length === 1 && sections[0].rows.length === 1;
  const [{ section, rows }] = sections;
  const [{ row, seats: numbers, count }] = rows;
  const length = section.length + row.length + numbers.length;
  const spoken = sections
    .flatMap((s) =>
      s.rows.map((r) =>
        [s.section && `Section ${s.section}`, r.row && `Row ${r.row}`, r.seats && `${seatWord(r.count)} ${r.seats}`].filter(Boolean).join(", "),
      ),
    )
    .join(". ");

  if (single && length <= COLUMN_CHARS) {
    const value = length <= LARGE_CHARS && section.length <= LARGE_SECTION_CHARS ? styles.large : styles.medium;
    const cells = [
      { label: "Section", value: section },
      { label: "Row", value: row },
      { label: seatWord(count), value: numbers },
    ].filter((cell) => cell.value);
    return (
      <View style={[styles.columns, !plain && styles.fill]} accessible accessibilityLabel={spoken}>
        {cells.map((cell, i) => (
          <View key={cell.label} style={[styles.cell, i > 0 && styles.cellRuled]}>
            <Text style={styles.label}>{cell.label}</Text>
            <Text style={value}>{cell.value}</Text>
          </View>
        ))}
      </View>
    );
  }

  const line = single ? styles.medium : styles.small;
  return (
    <View style={[styles.stack, !plain && styles.fill]} accessible accessibilityLabel={spoken}>
      {sections.map((s) => (
        <View key={s.section} style={styles.section}>
          {s.section ? (
            <Text style={line}>
              <Text style={styles.muted}>Section </Text>
              {s.section}
            </Text>
          ) : null}
          {s.rows.map((r) => (
            <View key={r.row} style={styles.line}>
              {r.row ? (
                <Text style={[line, styles.row]}>
                  <Text style={styles.muted}>Row </Text>
                  {r.row}
                </Text>
              ) : null}
              {r.seats ? (
                <Text style={[line, styles.numbers]}>
                  <Text style={styles.muted}>{seatWord(r.count)} </Text>
                  {r.seats}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  fill: {
    borderRadius: radius.md,
    backgroundColor: colors.surfaceCard,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  columns: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  cell: {
    flexGrow: 1,
    flexShrink: 1,
    gap: 2,
  },
  cellRuled: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: colors.borderStrong,
    paddingLeft: spacing.md,
  },
  label: {
    ...type.captionStrong,
    color: colors.textSecondary,
  },
  large: {
    ...type.display,
    color: colors.foreground,
  },
  medium: {
    ...type.title,
    color: colors.foreground,
  },
  small: {
    ...type.heading,
    color: colors.foreground,
  },
  muted: {
    color: colors.textSecondary,
  },
  stack: {
    gap: spacing.md,
  },
  section: {
    gap: 2,
  },
  line: {
    flexDirection: "row",
    gap: spacing.md,
  },
  // Row names line up down the block; a long one gives way so the seats keep half the line.
  row: {
    minWidth: 72,
    maxWidth: "50%",
  },
  numbers: {
    flex: 1,
    minWidth: 0,
  },
}));
