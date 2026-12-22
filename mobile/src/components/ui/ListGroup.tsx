import React from "react";
import { Text, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { SectionTitle } from "@/components/ui/SectionTitle";
import { createStyles } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";

type ListGroupProps = {
  children: React.ReactNode;
  title?: string;
  action?: React.ReactNode;
  footer?: string;
  // "flush" puts the content on a soft panel instead, for grids and editors that draw their own padding.
  flush?: boolean;
  style?: StyleProp<ViewStyle>;
};

// A plain list on the page: an optional title, rows split by hairlines, and a quiet footer note.
export function ListGroup({ children, title, action, footer, flush = false, style }: ListGroupProps) {
  const styles = useStyles();
  return (
    <View style={style}>
      {title ? (
        <SectionTitle variant="kicker" action={action}>
          {title}
        </SectionTitle>
      ) : null}
      <View style={flush && styles.flush}>{children}</View>
      {footer ? <Text style={styles.footer}>{footer}</Text> : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  flush: {
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSubtle,
    overflow: "hidden",
  },
  footer: {
    ...type.caption,
    color: colors.textSecondary,
    marginTop: spacing.sm,
  },
}));
