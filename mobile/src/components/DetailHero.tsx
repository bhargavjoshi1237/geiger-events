import React from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { EventCover } from "@/components/EventCover";
import { ScreenHeader } from "@/components/ScreenHeader";
import { createStyles } from "@/theme/theme";
import { spacing, type } from "@/theme/tokens";

type DetailHeroProps = {
  navTitle: string;
  cover?: string | null;
  kicker?: string;
  name: string;
  meta?: string;
  onBack?: () => void;
};

// How event, ticket and order pages open: the nav bar, the cover edge to edge, then the name and the one line that matters.
export function DetailHero({ navTitle, cover, kicker, name, meta, onBack }: DetailHeroProps) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  return (
    <View>
      <ScreenHeader title={navTitle} onBack={onBack} />
      {cover ? (
        <View style={styles.cover}>
          <EventCover uri={cover} height={Math.round(Math.min(width * 0.72, 380))} radius={0} />
        </View>
      ) : null}
      <View style={styles.text}>
        {kicker ? <Text style={styles.kicker}>{kicker}</Text> : null}
        <Text style={styles.name}>{name}</Text>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
      </View>
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  cover: {
    marginHorizontal: -spacing.gutter,
  },
  text: {
    gap: spacing.xs,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xl,
  },
  kicker: {
    ...type.bodyStrong,
    color: colors.textSecondary,
  },
  name: {
    ...type.display,
    color: colors.foreground,
  },
  meta: {
    ...type.body,
    color: colors.textSecondary,
  },
}));
