import { Image } from "expo-image";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { Icon } from "@/components/ui/icons";
import { Perforation } from "@/components/ui/Perforation";
import { Pill } from "@/components/ui/Pill";
import { tapFeedback } from "@/lib/haptics";
import { seatLines } from "@/lib/seats";
import type { Tone } from "@/lib/status";
import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing, spring, type } from "@/theme/tokens";

type TicketPassCardProps = {
  image?: string | null;
  name: string;
  ticketLine: string;
  venue?: string;
  seat?: string;
  status?: { label: string; tone: Tone } | null;
  timing: string;
  price: string;
  muted?: boolean;
  onPress: () => void;
  onShowPass?: () => void;
};

// The stacked pass in the Tickets wallet: detail block, tear line, then the stub row.
export function TicketPassCard({
  image,
  name,
  ticketLine,
  venue,
  seat,
  status,
  timing,
  price,
  muted = false,
  onPress,
  onShowPass,
}: TicketPassCardProps) {
  const styles = useStyles();
  const colors = useColors();
  const scaleRef = useSharedValue(1);
  const pressIn = () => {
    scaleRef.value = withSpring(0.985, spring);
  };
  const pressOut = () => {
    scaleRef.value = withSpring(1, spring);
  };
  const animStyle = useAnimatedStyle(() => ({ transform: [{ scale: scaleRef.value }] }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, seat, status ? status.label : timing].filter(Boolean).join(", ")}
      onPressIn={pressIn}
      onPressOut={pressOut}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
    >
      <Animated.View style={[styles.card, muted && styles.cardMuted, animStyle]}>
        <View style={styles.head}>
          <View style={styles.cover}>
            {image ? (
              <Image
                source={{ uri: image }}
                contentFit="cover"
                transition={200}
                style={StyleSheet.absoluteFill}
              />
            ) : (
              <Text style={styles.coverInitial}>{(name || "E").slice(0, 1).toUpperCase()}</Text>
            )}
          </View>
          <View style={styles.headStack}>
            <Text style={styles.name} numberOfLines={2}>
              {name || "Untitled event"}
            </Text>
            <Text style={styles.ticketLine} numberOfLines={2}>
              {ticketLine}
            </Text>
            {venue ? (
              <Text style={styles.venue} numberOfLines={1}>
                {venue}
              </Text>
            ) : null}
          </View>
        </View>

        {seat ? <Text style={styles.seat}>{seatLines(seat)}</Text> : null}

        <Perforation notchColor={colors.background} />

        <View style={styles.stub}>
          <View style={styles.stubStatus}>
            {/* Status takes the timing slot when present: same footprint, date stays in the head. */}
            {status ? (
              <Pill label={status.label} tone={status.tone} />
            ) : (
              <Pill label={timing} tone={muted ? "neutral" : "success"} dot={false} />
            )}
          </View>
          <Text style={styles.price} numberOfLines={1}>{price}</Text>
          {onShowPass ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Show pass for ${name}`}
              hitSlop={6}
              onPress={() => {
                tapFeedback();
                onShowPass();
              }}
              style={({ pressed }) => [
                styles.passBtn,
                muted && styles.passBtnMuted,
                pressed && styles.pressed,
              ]}
            >
              <Icon
                name="qr-code"
                size={15}
                color={muted ? colors.foreground : colors.primaryForeground}
              />
              <Text style={[styles.passBtnText, muted && styles.passBtnTextMuted]}>Pass</Text>
            </Pressable>
          ) : null}
        </View>
      </Animated.View>
    </Pressable>
  );
}

const useStyles = createStyles((colors) => ({
  card: {
    backgroundColor: colors.surfaceCard,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  cardMuted: {
    backgroundColor: colors.surfaceSubtle,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: spacing.lg,
  },
  cover: {
    width: 72,
    height: 72,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: radius.sm,
    backgroundColor: colors.media,
  },
  coverInitial: {
    ...type.title,
    color: colors.onMedia,
  },
  headStack: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  name: {
    ...type.subhead,
    color: colors.foreground,
  },
  ticketLine: {
    ...type.body,
    fontSize: 14,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  venue: {
    ...type.body,
    fontSize: 14,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  // The card's full width, so one row of seats stays on one line and a longer order wraps.
  seat: {
    ...type.labelStrong,
    marginTop: -spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    color: colors.foreground,
  },
  stub: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
  },
  stubStatus: {
    flexShrink: 1,
  },
  price: {
    ...type.label,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  passBtn: {
    height: 38,
    marginLeft: "auto",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
  },
  passBtnMuted: {
    backgroundColor: "transparent",
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
  },
  pressed: {
    opacity: 0.7,
  },
  passBtnText: {
    ...type.labelStrong,
    color: colors.primaryForeground,
  },
  passBtnTextMuted: {
    color: colors.foreground,
  },
}));
