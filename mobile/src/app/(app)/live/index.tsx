import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";

import { Icon } from "@/components/ui/icons";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pill } from "@/components/ui/Pill";
import { LiveDot } from "@/components/ui/LiveDot";
import { Screen } from "@/components/ui/Screen";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { SkeletonList } from "@/components/ui/Skeleton";
import { fmtDate, fmtClock, isToday } from "@/lib/format";
import { usePoll } from "@/lib/use_poll";
import { usePortalData } from "@/state/data";
import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";
import type { LiveRoom } from "@/types/portal";

const stagger = (i: number) => Math.min(i, 11) * 40;
const POLL_MS = 30_000;
const SOON_SECONDS = 3600;

function countdownLabel(seconds: number | null): string {
  if (seconds === null || seconds <= 0) return "";
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `Opens in ${mins}m`;
  const hours = Math.floor(mins / 60);
  return `Opens in ${hours}h ${mins % 60}m`;
}

export default function LiveScreen() {
  const styles = useStyles();
  const router = useRouter();
  const { live, loading, refreshLive } = usePortalData();

  usePoll(refreshLive, POLL_MS, true);

  const { now, next } = useMemo(() => {
    const rooms = live || [];
    return {
      now: rooms.filter((r) => r.openNow),
      next: rooms
        .filter((r) => !r.openNow)
        .sort(
          (a, b) =>
            new Date(a.startsAt || 0).getTime() - new Date(b.startsAt || 0).getTime(),
        ),
    };
  }, [live]);

  const first = now[0] || null;

  return (
    <Screen scroll>
      <ScreenHeader
        title="Live"
        right={
          now.length ? (
            <View style={styles.liveNowPill}>
              <LiveDot size={7} />
              <Text style={styles.liveNowText}>
                {now.length} live now
              </Text>
            </View>
          ) : null
        }
      />

      {live === null && loading.live ? (
        <SkeletonList rows={3} />
      ) : !live?.length ? (
        <EmptyState
          icon="radio"
          title="Nothing live"
          message="Rooms, webinars and breakouts you have access to open here."
        />
      ) : (
        <Animated.View layout={LinearTransition} style={styles.stack}>
          {first ? (
            <Animated.View entering={FadeInDown.delay(stagger(0)).springify()}>
              <FeaturedRoom room={first} onOpen={() => router.push(`/live/${first.id}`)} />
            </Animated.View>
          ) : null}

          {now.slice(1).length ? (
            <View>
              <SectionTitle>Also live</SectionTitle>
              <View>
                {now.slice(1).map((room, idx) => (
                  <Animated.View
                    key={room.id}
                    entering={FadeInDown.delay(stagger(idx + 1)).springify()}
                  >
                    <UpcomingRow room={room} onPress={() => router.push(`/live/${room.id}`)} live />
                  </Animated.View>
                ))}
              </View>
            </View>
          ) : null}

          {next.length ? (
            <View>
              <SectionTitle>Coming up</SectionTitle>
              <View>
                {next.map((room, idx) => (
                  <Animated.View
                    key={room.id}
                    entering={FadeInDown.delay(stagger(idx)).springify()}
                    layout={LinearTransition}
                  >
                    <UpcomingRow room={room} onPress={() => router.push(`/live/${room.id}`)} />
                  </Animated.View>
                ))}
              </View>
            </View>
          ) : null}
        </Animated.View>
      )}
    </Screen>
  );
}

function FeaturedRoom({ room, onOpen }: { room: LiveRoom; onOpen: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const canWatch = Boolean(room.watchUrl);
  const meta = [room.eventName, room.planName].filter(Boolean).join(" · ");

  return (
    <View style={styles.featured}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${room.name}`}
        onPress={onOpen}
        style={styles.poster}
      >
        <View style={styles.playDisc}>
          <Icon name="play" size={26} color={colors.paperForeground} style={styles.playGlyph} />
        </View>
        <View style={styles.liveChip}>
          <LiveDot size={6} />
          <Text style={styles.liveChipText}>Live</Text>
        </View>
        {room.liveNow > 0 ? (
          <View style={styles.watchingChip}>
            <Text style={styles.watchingText}>{room.liveNow} watching</Text>
          </View>
        ) : null}
      </Pressable>
      <View style={styles.featuredBody}>
        <Text style={styles.featuredName} numberOfLines={2}>
          {room.name}
        </Text>
        {meta ? (
          <Text style={styles.featuredMeta} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
        <View style={styles.featuredAction}>
          {canWatch ? (
            <Button title="Join room" icon="radio" onPress={onOpen} fullWidth />
          ) : room.joinUrl ? (
            <Button
              title="Join room"
              icon="external-link"
              onPress={() => void WebBrowser.openBrowserAsync(room.joinUrl)}
              fullWidth
            />
          ) : (
            <Button title="Opens soon" disabled fullWidth />
          )}
        </View>
      </View>
    </View>
  );
}

function UpcomingRow({
  room,
  onPress,
  live = false,
}: {
  room: LiveRoom;
  onPress: () => void;
  live?: boolean;
}) {
  const styles = useStyles();
  const colors = useColors();
  const soon =
    !live && room.secondsUntilStart !== null && room.secondsUntilStart <= SOON_SECONDS;
  // Some locales separate the meridiem with a narrow no-break space, so split on any whitespace.
  const clock = room.startsAt ? fmtClock(room.startsAt) : "";
  const [time, suffix] = clock.split(/\s+/);
  const sub = live
    ? [room.liveNow > 0 ? `${room.liveNow} watching` : null, room.eventName]
        .filter(Boolean)
        .join(" · ")
    : [
        countdownLabel(room.secondsUntilStart) ||
          (room.startsAt && !isToday(room.startsAt) ? fmtDate(room.startsAt) : room.state),
        room.eventName,
      ]
        .filter(Boolean)
        .join(" · ");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${room.name}, ${sub}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.timeCol}>
        <Text style={styles.time}>{time || "—"}</Text>
        {suffix ? <Text style={styles.timeSuffix}>{suffix}</Text> : null}
      </View>
      <View style={styles.rowStack}>
        <Text style={styles.rowName} numberOfLines={1}>
          {room.name}
        </Text>
        {sub ? (
          <Text style={styles.rowSub} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      {live ? (
        <LiveDot size={8} />
      ) : soon ? (
        <Pill label="Soon" tone="warning" dot={false} />
      ) : (
        <Icon name="chevron-right" size={20} color={colors.foreground} />
      )}
    </Pressable>
  );
}

const useStyles = createStyles((colors) => ({
  stack: {
    gap: spacing.xxl,
  },
  pressed: {
    opacity: 0.7,
  },
  liveNowPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  liveNowText: {
    ...type.label,
    color: colors.foreground,
  },
  featured: {
    gap: spacing.lg,
  },
  poster: {
    aspectRatio: 16 / 9,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    backgroundColor: colors.media,
  },
  playDisc: {
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    backgroundColor: colors.mediaControl,
  },
  playGlyph: {
    marginLeft: 4,
  },
  liveChip: {
    position: "absolute",
    top: spacing.md,
    left: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.scrimStrong,
    paddingVertical: 5,
    paddingHorizontal: spacing.md,
  },
  liveChipText: {
    ...type.captionStrong,
    color: colors.onMedia,
  },
  watchingChip: {
    position: "absolute",
    bottom: spacing.md,
    right: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.scrim,
    paddingVertical: 4,
    paddingHorizontal: spacing.sm,
  },
  watchingText: {
    ...type.captionStrong,
    color: colors.onMedia,
  },
  featuredBody: {
    gap: spacing.xs,
  },
  featuredName: {
    ...type.title,
    color: colors.foreground,
  },
  featuredMeta: {
    ...type.body,
    color: colors.textSecondary,
  },
  featuredAction: {
    marginTop: spacing.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
    paddingVertical: spacing.lg,
  },
  timeCol: {
    width: 52,
  },
  time: {
    ...type.subhead,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  timeSuffix: {
    ...type.caption,
    color: colors.textSecondary,
  },
  rowStack: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  rowName: {
    ...type.subhead,
    color: colors.foreground,
  },
  rowSub: {
    ...type.body,
    fontSize: 14,
    lineHeight: 19,
    color: colors.textSecondary,
  },
}));
