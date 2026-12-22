import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";

import { Icon } from "@/components/ui/icons";
import { Avatar } from "@/components/ui/Avatar";
import { CountBadge } from "@/components/ui/CountBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonList } from "@/components/ui/Skeleton";
import { fmtCompactTime } from "@/lib/format";
import { usePoll } from "@/lib/use_poll";
import { usePortalData } from "@/state/data";
import { createStyles, useColors } from "@/theme/theme";
import { spacing, type } from "@/theme/tokens";

type ChannelListProps = {
  kind: "event" | "qa";
  emptyTitle: string;
  emptyMessage: string;
  routeBase: string;
};

const stagger = (i: number) => Math.min(i, 11) * 40;
const POLL_MS = 15_000;

export function ChannelList({ kind, emptyTitle, emptyMessage, routeBase }: ChannelListProps) {
  const styles = useStyles();
  const colors = useColors();
  const router = useRouter();
  const { channels, qaChannels, refreshChannels } = usePortalData();

  usePoll(refreshChannels, POLL_MS, true);

  const list = kind === "qa" ? qaChannels : channels;

  if (list === null) return <SkeletonList rows={4} />;
  if (!list.length) {
    return <EmptyState icon="message-circle" title={emptyTitle} message={emptyMessage} />;
  }

  return (
    <Animated.View layout={LinearTransition}>
      {list.map((c, idx) => {
        const announce = c.postingMode === "announce";
        return (
          <Animated.View
            key={c.id}
            entering={FadeInDown.delay(stagger(idx)).springify()}
            layout={LinearTransition}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={[c.name, announce ? "announcements only" : null, c.unread ? `${c.unread} unread` : null].filter(Boolean).join(", ")}
              onPress={() => router.push(`${routeBase}/${c.id}` as Href)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <Avatar name={c.name} size={48} />
              <View style={styles.stack}>
                <View style={styles.titleRow}>
                  <Text style={styles.name} numberOfLines={1}>
                    {c.name}
                  </Text>
                  {announce ? (
                    <Icon name="volume-2" size={16} color={colors.textSecondary} />
                  ) : null}
                </View>
                <Text style={styles.preview} numberOfLines={1}>
                  {c.lastPreview || c.topic || "No messages yet"}
                </Text>
              </View>
              <View style={styles.trailing}>
                <Text style={styles.time}>{fmtCompactTime(c.lastMessageAt)}</Text>
                {c.unread > 0 ? <CountBadge value={c.unread > 99 ? "99+" : c.unread} /> : null}
              </View>
            </Pressable>
          </Animated.View>
        );
      })}
    </Animated.View>
  );
}

const useStyles = createStyles((colors) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
    paddingVertical: spacing.lg,
  },
  pressed: {
    opacity: 0.7,
  },
  stack: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  name: {
    ...type.subhead,
    flexShrink: 1,
    color: colors.foreground,
  },
  preview: {
    ...type.body,
    fontSize: 14,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  trailing: {
    alignItems: "flex-end",
    gap: 6,
  },
  time: {
    ...type.caption,
    color: colors.textSecondary,
  },
}));
