import React, { useEffect } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { createStyles } from "@/theme/theme";
import { radius, spacing } from "@/theme/tokens";

type SkeletonProps = {
  width?: number | `${number}%`;
  height: number;
  radius?: number;
  circle?: boolean;
};

export function Skeleton({
  width = "100%",
  height,
  radius: round = radius.sm,
  circle = false,
}: SkeletonProps) {
  const styles = useStyles();
  const opacity = useSharedValue(0.35);
  useEffect(() => {
    opacity.value = withRepeat(
      withTiming(0.7, { duration: 900, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
    return () => cancelAnimation(opacity);
  }, [opacity]);
  const animStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      style={[
        styles.block,
        {
          width,
          height,
          borderRadius: circle ? height / 2 : round,
        },
        animStyle,
      ]}
    />
  );
}

type SkeletonListProps = {
  rows?: number;
  variant?: "rows" | "chat";
};

// Mirrors a flat list: title, a line under it, and a trailing value.
export function SkeletonList({ rows = 4, variant = "rows" }: SkeletonListProps) {
  const styles = useStyles();
  if (variant === "chat") return <ChatSkeleton rows={rows} />;
  return (
    <View>
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={styles.row}>
          <View style={styles.rowStack}>
            <Skeleton width="55%" height={16} radius={4} />
            <Skeleton width="80%" height={13} radius={4} />
          </View>
          <Skeleton width={36} height={13} radius={4} />
        </View>
      ))}
    </View>
  );
}

// Alternating bubbles mirroring MessageBubble alignment.
function ChatSkeleton({ rows = 5 }: { rows?: number }) {
  const styles = useStyles();
  return (
    <View style={styles.list}>
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={[styles.chatRow, i % 2 === 1 && styles.chatRowRight]}>
          {i % 2 === 0 ? <Skeleton width={32} height={32} circle /> : null}
          <Skeleton
            width={i % 3 === 0 ? "72%" : i % 3 === 1 ? "55%" : "64%"}
            height={44}
            radius={radius.lg}
          />
        </View>
      ))}
    </View>
  );
}

function CountdownSkeleton() {
  const styles = useStyles();
  return (
    <View style={styles.countdownRow}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={styles.fill}>
          <Skeleton height={56} radius={radius.sm} />
        </View>
      ))}
    </View>
  );
}

function ActionsSkeleton() {
  const styles = useStyles();
  return (
    <View style={styles.countdownRow}>
      <View style={styles.fill}>
        <Skeleton height={52} radius={radius.pill} />
      </View>
      <Skeleton width={52} height={52} circle />
      <Skeleton width={52} height={52} circle />
    </View>
  );
}

// Mirrors the gated content of HomeScreen: full-bleed hero, countdown, actions, shortcuts, orders.
// The greeting title renders above this, so it starts at the hero.
export function HomeSkeleton() {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  return (
    <View style={styles.stack}>
      <View style={styles.hero}>
        <View style={styles.bleed}>
          <Skeleton height={Math.min(width, 440)} radius={0} />
        </View>
        <CountdownSkeleton />
        <ActionsSkeleton />
      </View>
      <View style={styles.shortcutRow}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} width={148} height={132} radius={radius.sm} />
        ))}
      </View>
      <SkeletonList rows={3} />
    </View>
  );
}

// Mirrors the gated content of TicketsScreen: stacked pass cards.
// Title and Upcoming/Past segmented render above this.
export function TicketsSkeleton() {
  const styles = useStyles();
  return (
    <View style={styles.stack}>
      <View style={styles.list}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.passCard}>
            <View style={styles.passHead}>
              <Skeleton width={72} height={72} radius={radius.sm} />
              <View style={styles.rowStack}>
                <Skeleton width="75%" height={16} radius={4} />
                <Skeleton width="90%" height={13} radius={4} />
                <Skeleton width="55%" height={12} radius={4} />
              </View>
            </View>
            <View style={styles.passStub}>
              <Skeleton width={72} height={24} radius={radius.pill} />
              <Skeleton width={52} height={15} radius={4} />
              <Skeleton width={84} height={38} radius={radius.pill} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

// Mirrors the gated content of EventDetailScreen: cover, name, actions, countdown, details.
// The nav header renders above this in the loading branch.
export function EventDetailSkeleton() {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  return (
    <View style={styles.hero}>
      <View style={styles.bleed}>
        <Skeleton height={Math.round(Math.min(width * 0.72, 380))} radius={0} />
      </View>
      <Skeleton width="70%" height={30} radius={4} />
      <Skeleton width="50%" height={15} radius={4} />
      <ActionsSkeleton />
      <CountdownSkeleton />
      <SkeletonList rows={4} />
    </View>
  );
}

// Mirrors the gated content of WatchScreen: 212 featured poster, thumb rows.
// The Watch title renders above this.
export function WatchSkeleton() {
  const styles = useStyles();
  return (
    <View style={styles.stack}>
      <View style={styles.list}>
        <Skeleton height={212} radius={radius.md} />
        <Skeleton width="80%" height={18} radius={4} />
        <Skeleton width="60%" height={14} radius={4} />
      </View>
      <View style={styles.list}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.watchRow}>
            <Skeleton width={136} height={76} radius={radius.sm} />
            <View style={styles.rowStack}>
              <Skeleton width="85%" height={14} radius={4} />
              <Skeleton width="60%" height={12} radius={4} />
              <Skeleton width="50%" height={11} radius={4} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

// Mirrors InboxScreen rows: avatar, title with its time, one preview line.
// Title and filter chips render above this.
export function InboxSkeleton() {
  const styles = useStyles();
  return (
    <View>
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={styles.row}>
          <Skeleton width={48} height={48} circle />
          <View style={styles.rowStack}>
            <View style={styles.rowTitleLine}>
              <Skeleton width="55%" height={16} radius={4} />
              <Skeleton width={28} height={12} radius={4} />
            </View>
            <Skeleton width="85%" height={14} radius={4} />
          </View>
        </View>
      ))}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  block: {
    backgroundColor: colors.surfaceStrong,
  },
  hero: {
    gap: spacing.lg,
  },
  bleed: {
    marginHorizontal: -spacing.gutter,
  },
  fill: {
    flex: 1,
  },
  list: {
    gap: spacing.md,
  },
  stack: {
    gap: spacing.xxl + spacing.sm,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    paddingVertical: 17,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
  },
  rowStack: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  rowTitleLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  chatRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
  },
  chatRowRight: {
    justifyContent: "flex-end",
  },
  countdownRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  shortcutRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  passCard: {
    backgroundColor: colors.surfaceCard,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  passHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: spacing.lg,
  },
  passStub: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    padding: spacing.lg,
    paddingTop: spacing.md,
  },
  watchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
  },
}));
