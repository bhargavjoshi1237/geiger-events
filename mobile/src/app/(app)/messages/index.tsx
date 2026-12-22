import { useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";

import { ScreenHeader } from "@/components/ScreenHeader";
import { Avatar } from "@/components/ui/Avatar";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { Pill } from "@/components/ui/Pill";
import { Screen } from "@/components/ui/Screen";
import { SkeletonList } from "@/components/ui/Skeleton";
import { fmtCompactTime } from "@/lib/format";
import { THREAD_STATUS, statusPill } from "@/lib/status";
import { usePortalData } from "@/state/data";
import { createStyles } from "@/theme/theme";
import { fonts, spacing, type } from "@/theme/tokens";
import type { Thread } from "@/types/portal";

const stagger = (i: number) => Math.min(i, 11) * 40;

export default function MessagesScreen() {
  const router = useRouter();
  const { threads, loading } = usePortalData();

  return (
    <Screen scroll>
      <ScreenHeader
        title="Organiser"
        subtitle="Direct threads about your orders"
        right={
          <IconButton
            icon="square-pen"
            label="New message"
            variant="primary"
            iconSize={20}
            onPress={() => router.push("/messages/new")}
          />
        }
      />

      {loading.threads && threads === null ? (
        <SkeletonList rows={4} />
      ) : threads?.length ? (
        <Animated.View layout={LinearTransition}>
          {threads.map((t, idx) => (
            <Animated.View
              key={t.id}
              entering={FadeInDown.delay(stagger(idx)).springify()}
              layout={LinearTransition}
            >
              <ThreadRow t={t} onPress={() => router.push(`/messages/${t.id}`)} />
            </Animated.View>
          ))}
        </Animated.View>
      ) : (
        <EmptyState
          icon="mail"
          title="No messages"
          message="Reach out to an organiser about any order. Replies land here and in your inbox."
          actionLabel="New message"
          onAction={() => router.push("/messages/new")}
        />
      )}
    </Screen>
  );
}

function ThreadRow({ t, onPress }: { t: Thread; onPress: () => void }) {
  const styles = useStyles();
  const pill = statusPill(THREAD_STATUS, t.status);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t.unread ? `${t.subject}, unread` : t.subject}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Avatar name={t.subject} size={48} />
      <View style={styles.stack}>
        <View style={styles.titleRow}>
          <Text style={[styles.subject, t.unread && styles.subjectUnread]} numberOfLines={1}>
            {t.subject}
          </Text>
          <Text style={styles.time}>{fmtCompactTime(t.lastMessageAt)}</Text>
        </View>
        {t.preview ? (
          <Text style={styles.preview} numberOfLines={1}>
            {t.preview}
          </Text>
        ) : null}
        <Pill label={pill.label} tone={pill.tone} />
      </View>
      {t.unread ? <View style={styles.dot} /> : null}
    </Pressable>
  );
}

const useStyles = createStyles((colors) => ({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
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
    gap: 5,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.sm,
  },
  subject: {
    ...type.subhead,
    fontFamily: fonts.regular,
    flex: 1,
    color: colors.foreground,
  },
  subjectUnread: {
    fontFamily: fonts.semibold,
  },
  time: {
    ...type.caption,
    color: colors.textSecondary,
  },
  preview: {
    ...type.body,
    fontSize: 14,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: colors.primary,
    marginTop: 6,
  },
}));
