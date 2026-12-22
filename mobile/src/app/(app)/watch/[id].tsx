import { useLocalSearchParams } from "expo-router";
import React from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icons";
import { ScreenHeader } from "@/components/ScreenHeader";
import { VideoPlayer } from "@/components/VideoPlayer";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pill } from "@/components/ui/Pill";
import { Screen } from "@/components/ui/Screen";
import { SkeletonList } from "@/components/ui/Skeleton";
import { fmtDate } from "@/lib/format";
import { goBack } from "@/lib/nav_history";
import { usePortalData } from "@/state/data";
import { createStyles, useColors } from "@/theme/theme";
import { spacing, type } from "@/theme/tokens";
import type { WatchItem } from "@/types/portal";

export default function WatchDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { watch, loading } = usePortalData();

  if (loading.watch) {
    return (
      <Screen scroll>
        <ScreenHeader title="Watch" />
        <SkeletonList rows={4} />
      </Screen>
    );
  }

  const item = watch?.find((w) => w.id === id);
  if (!item) {
    return (
      <Screen scroll>
        <ScreenHeader title="Watch" />
        <EmptyState
          icon="circle-play"
          title="Recording not found"
          message="This recording isn't on your account anymore."
          actionLabel="Go back"
          onAction={() => goBack()}
        />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <ScreenHeader title="Watch" />
      <PlayerView item={item} />
    </Screen>
  );
}

function PlayerView({ item }: { item: WatchItem }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <>
      <View style={styles.playerSlot}>
        <VideoPlayer
          url={item.videoUrl}
          heartbeatId={item.id}
          thumbnailUrl={item.thumbnailUrl}
        />
      </View>

      <Text style={styles.name}>{item.name}</Text>
      <Text style={styles.meta}>
        {[item.session, item.speaker ? `with ${item.speaker}` : null, item.eventName]
          .filter(Boolean)
          .join(" · ")}
      </Text>
      {item.description ? <Text style={styles.description}>{item.description}</Text> : null}
      {item.tags.length ? (
        <View style={styles.tags}>
          {item.tags.map((t) => (
            <Pill key={t} label={t} tone="neutral" />
          ))}
        </View>
      ) : null}
      <View style={styles.access}>
        <Icon name="circle-check" size={14} color={colors.textSecondary} />
        <Text style={styles.accessText}>Included with {item.planName}</Text>
      </View>
      {item.expiresAt ? (
        <Text style={styles.until}>Available until {fmtDate(item.expiresAt)}</Text>
      ) : null}
    </>
  );
}

const useStyles = createStyles((colors) => ({
  playerSlot: {
    marginBottom: spacing.xl,
  },
  name: {
    ...type.title,
    color: colors.foreground,
    marginBottom: spacing.xs,
  },
  meta: {
    ...type.body,
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
  description: {
    ...type.body,
    color: colors.foreground,
    marginBottom: spacing.lg,
  },
  tags: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  access: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
  },
  accessText: {
    ...type.body,
    color: colors.textSecondary,
  },
  until: {
    ...type.body,
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
}));
