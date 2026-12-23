import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";

import { Icon, type IconName } from "@/components/ui/icons";
import { Countdown } from "@/components/Countdown";
import { EventCover } from "@/components/EventCover";
import { ScreenTitle } from "@/components/ScreenTitle";
import { SeatBlock } from "@/components/SeatBlock";
import { ShareTicketSheet } from "@/components/ShareTicketSheet";
import { TicketQr } from "@/components/TicketQr";
import { TeamCard } from "@/components/TeamCard";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { IconTile } from "@/components/ui/IconTile";
import { ListRow } from "@/components/ui/ListRow";
import { Perforation } from "@/components/ui/Perforation";
import { LiveDot } from "@/components/ui/LiveDot";
import { Screen } from "@/components/ui/Screen";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { HomeSkeleton } from "@/components/ui/Skeleton";
import { directionsUrl, openDirections } from "@/lib/calendar";
import {
  capitalize,
  firstName,
  fmtDate,
  fmtShortDay,
  greeting,
  isToday,
  isUpcoming,
  money,
  pluralize,
} from "@/lib/format";
import { ORDER_STATUS, statusPill } from "@/lib/status";
import { useAppConfig } from "@/state/app_config";
import { usePortalData } from "@/state/data";
import { useSession } from "@/state/session";
import { createStyles, ThemeScope, useColors } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";
import type { AppSection, Entitlement, LiveRoom, Ticket } from "@/types/portal";

const stagger = (i: number) => Math.min(i, 11) * 40;

export default function HomeScreen() {
  const styles = useStyles();
  const colors = useColors();
  const router = useRouter();
  const { member } = useSession();
  const { data, live, channels, counts } = usePortalData();
  const { home, isOn } = useAppConfig();

  const nextTicket = useMemo(() => {
    const upcoming = (data?.tickets || [])
      .filter((t) => t.eventDate && isUpcoming(t.eventDate) && !t.refund)
      .sort((a, b) => new Date(a.eventDate).getTime() - new Date(b.eventDate).getTime());
    return upcoming[0] || null;
  }, [data]);

  const liveRoom = useMemo(() => (live || []).find((r) => r.openNow) || null, [live]);
  const recentOrders = (data?.orders || []).slice(0, 3);
  const eventDay = Boolean(nextTicket && isToday(nextTicket.eventDate));
  const loading = data === null;

  // Greet with the name they put on a ticket — that is what staff read at the door.
  const greetName = useMemo(() => {
    const onTicket =
      nextTicket?.buyerName?.trim() ||
      (data?.tickets || []).find((t) => t.buyerName?.trim())?.buyerName;
    return capitalize(firstName(onTicket || member?.name, member?.email));
  }, [nextTicket, data, member]);

  const chatCount = (channels || []).length;
  const chatUnread = (channels || []).reduce((sum, c) => sum + (c.unread || 0), 0);
  const activePlan = (data?.memberships || []).find((m) => m.status === "Active") || null;
  const [sharingTicket, setSharingTicket] = useState<Ticket | null>(null);

  return (
    <Screen scroll>
      {eventDay ? (
        <TodayHeader />
      ) : (
        <ScreenTitle
          eyebrow={`${greeting()},`}
          title={greetName}
          right={
            <>
              <IconButton
                icon="geiger"
                label="Notifications"
                badge={Boolean(counts.notifications)}
                onPress={() => router.push("/notifications")}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Account"
                onPress={() => router.push("/account")}
              >
                <Avatar name={member?.name} email={member?.email} size={44} />
              </Pressable>
            </>
          }
        />
      )}

      {loading ? (
        <HomeSkeleton />
      ) : (
        <Animated.View layout={LinearTransition} style={styles.stack}>
          {home.welcome ? (
            <Card tone="subtle">
              <Text style={styles.welcome}>{home.welcome}</Text>
            </Card>
          ) : null}

          <TeamCard />

          {nextTicket ? (
            <Animated.View entering={FadeInDown.delay(stagger(0)).springify()}>
              {eventDay ? (
                <EventDayPass
                  ticket={nextTicket}
                  onOpenPass={() => router.push(`/pass/${nextTicket.id}` as Href)}
                />
              ) : (
                <NextEventHero
                  ticket={nextTicket}
                  onShowPass={() => router.push(`/pass/${nextTicket.id}` as Href)}
                  onShare={() => setSharingTicket(nextTicket)}
                  onOpen={() =>
                    router.push(
                      (nextTicket.eventId
                        ? `/events/${nextTicket.eventId}`
                        : `/tickets/${nextTicket.id}`) as Href,
                    )
                  }
                />
              )}
            </Animated.View>
          ) : (
            <EmptyState
              icon="calendar"
              title="Nothing coming up"
              message="Tickets you buy show up here with a countdown and a pass."
              actionLabel="See your tickets"
              onAction={() => router.push("/tickets")}
            />
          )}

          {liveRoom && home.liveStrip && isOn("live") ? (
            <Animated.View entering={FadeInDown.delay(stagger(1)).springify()}>
              <LiveStrip room={liveRoom} onPress={() => router.push(`/live/${liveRoom.id}`)} />
            </Animated.View>
          ) : null}

          {eventDay && nextTicket ? (
            <Animated.View entering={FadeInDown.delay(stagger(2)).springify()}>
              <EventDayRows
                ticket={nextTicket}
                onOpenTicket={() => router.push(`/tickets/${nextTicket.id}`)}
              />
            </Animated.View>
          ) : null}

          {home.shortcuts.length ? (
            <Animated.View entering={FadeInDown.delay(stagger(3)).springify()}>
              <Shortcuts
                keys={home.shortcuts}
                counts={{
                  chats: chatCount,
                  chatsUnread: chatUnread,
                  watch: counts.watch || 0,
                  plan: activePlan?.planName || null,
                  liveNow: counts.liveNow || 0,
                  orders: counts.orders || 0,
                }}
                onGo={(href) => router.push(href)}
              />
            </Animated.View>
          ) : null}

          {recentOrders.length > 0 && home.recentOrders && isOn("orders") ? (
            <Animated.View entering={FadeInDown.delay(stagger(4)).springify()}>
              <SectionTitle
                action={
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="All orders"
                    onPress={() => router.push("/orders")}
                    hitSlop={12}
                    style={({ pressed }) => [styles.viewAllHit, pressed && styles.pressed]}
                  >
                    <Text style={styles.viewAll}>View all</Text>
                    <Icon name="chevron-right" size={16} color={colors.textSecondary} />
                  </Pressable>
                }
              >
                Recent orders
              </SectionTitle>
              {recentOrders.map((o, idx) => {
                const pill = statusPill(ORDER_STATUS, o.status);
                return (
                  <ListRow
                    key={o.id}
                    title={o.eventName}
                    subtitle={`${fmtDate(o.createdAt)} · ${pill.label}`}
                    trailing={<Text style={styles.orderTotal}>{money(o.total)}</Text>}
                    onPress={() => router.push(`/orders/${o.id}`)}
                    divider={idx < recentOrders.length - 1}
                  />
                );
              })}
            </Animated.View>
          ) : null}
        </Animated.View>
      )}
      {sharingTicket ? (
        <ShareTicketSheet
          ticket={sharingTicket}
          visible
          onClose={() => setSharingTicket(null)}
        />
      ) : null}
    </Screen>
  );
}

function TodayHeader() {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.todayRow}>
      <View style={styles.todayLeft}>
        <LiveDot size={8} />
        <Text style={styles.todayTitle}>Today</Text>
      </View>
      <View style={styles.offlinePill}>
        <Icon name="wifi-off" size={13} color={colors.mutedForeground} />
        <Text style={styles.offlineText}>Offline ready</Text>
      </View>
    </View>
  );
}

function NextEventHero({
  ticket,
  onShowPass,
  onShare,
  onOpen,
}: {
  ticket: Ticket;
  onShowPass: () => void;
  onShare: () => void;
  onOpen: () => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const { width } = useWindowDimensions();
  const loc = [ticket.venue, ticket.city].filter(Boolean).join(", ");
  const when = [ticket.eventDate ? fmtShortDay(ticket.eventDate) : "Date TBA", ticket.eventTime]
    .filter(Boolean)
    .join(" · ");

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${ticket.eventName}`}
        onPress={onOpen}
        style={styles.hero}
      >
        <EventCover uri={ticket.coverUrl} name={ticket.eventName} height={Math.min(width, 440)} radius={0} />
        <LinearGradient
          colors={[colors.scrimClear, colors.scrimStrong]}
          locations={[0.45, 1]}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.heroText} pointerEvents="none">
          <Text style={styles.heroKicker}>Next up</Text>
          <Text style={styles.heroName} numberOfLines={2}>
            {ticket.eventName}
          </Text>
          <Text style={styles.heroLine} numberOfLines={1}>
            {[when, loc].filter(Boolean).join(" · ")}
          </Text>
        </View>
      </Pressable>
      <View style={styles.heroBody}>
        <Countdown dateStr={ticket.eventDate} />
        <View style={styles.heroActions}>
          <View style={styles.heroPrimary}>
            <Button title="Show pass" icon="qr-code" onPress={onShowPass} fullWidth />
          </View>
          <IconButton
            icon="share"
            label="Share"
            size={52}
            onPress={onShare}
          />
          {directionsUrl(ticket) ? (
            <IconButton
              icon="navigation"
              label="Directions"
              size={52}
              onPress={() => void openDirections(ticket)}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}

function EventDayPass({ ticket, onOpenPass }: { ticket: Ticket; onOpenPass: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const loc = [ticket.venue, ticket.city].filter(Boolean).join(", ");
  const line = [
    `${ticket.ticket || "Admission"}${ticket.quantity > 1 ? ` × ${ticket.quantity}` : ""}`,
    loc,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View style={styles.pass}>
      <Text style={styles.passKicker}>
        {ticket.eventTime ? `Doors open ${ticket.eventTime}` : "Present at entrance"}
      </Text>
      <Text style={styles.passName} numberOfLines={2}>
        {ticket.eventName}
      </Text>
      <Text style={styles.passLine} numberOfLines={2}>
        {line}
      </Text>

      {ticket.seats?.length ? (
        <View style={styles.passSeats}>
          <ThemeScope scheme="light">
            <SeatBlock seats={ticket.seats} plain />
          </ThemeScope>
        </View>
      ) : null}

      <View style={styles.passRule}>
        <Perforation dashColor={colors.paperDash} notchColor={colors.background} notchSize={20} />
      </View>

      <View style={styles.passRow}>
        <TicketQr orderId={ticket.id} size={104} padded={false} />
        <View style={styles.passMeta}>
          <Text style={styles.passMetaLabel}>Order</Text>
          <Text style={styles.passCode}>{ticket.orderCode}</Text>
          <Text style={[styles.passMetaLabel, styles.passMetaSpaced]}>Attendee</Text>
          <Text style={styles.passAttendee} numberOfLines={1}>
            {ticket.buyerName || ticket.buyerEmail}
          </Text>
        </View>
      </View>

      <View style={styles.passAction}>
        <Button title="Open full pass" icon="maximize" variant="paper" onPress={onOpenPass} fullWidth />
      </View>
    </View>
  );
}

function EventDayRows({ ticket, onOpenTicket }: { ticket: Ticket; onOpenTicket: () => void }) {
  const collectables = (ticket.entitlements || []).filter((e) => e.entitled > 0);
  const loc = [ticket.venue, ticket.address, ticket.city].filter(Boolean).join(", ");

  return (
    <View>
      {collectables.length ? (
        <ListRow
          leading={<IconTile icon="package" />}
          title="Collect at the event"
          subtitle={collectables.map(collectSummary).join(" · ")}
          onPress={onOpenTicket}
        />
      ) : null}
      {directionsUrl(ticket) ? (
        <ListRow
          leading={<IconTile icon="navigation" />}
          title={ticket.venue || "Venue"}
          subtitle={loc || "Get directions"}
          onPress={() => void openDirections(ticket)}
        />
      ) : null}
    </View>
  );
}

function collectSummary(e: Entitlement): string {
  return e.remaining <= 0
    ? `${e.name} · collected`
    : `${e.name} · ${e.collected} of ${e.entitled}`;
}

type ShortcutCounts = {
  chats: number;
  chatsUnread: number;
  watch: number;
  plan: string | null;
  liveNow: number;
  orders: number;
};

type ShortcutMeta = {
  href: Href;
  icon: IconName;
  label: string;
  value: (c: ShortcutCounts) => string;
};

// Sections an organiser can pin to Home; keys match SHORTCUT_KEYS in lib/app_config/model.js.
const SHORTCUTS: Partial<Record<AppSection, ShortcutMeta>> = {
  community: {
    href: "/community",
    icon: "message-circle",
    label: "Group chat",
    value: (c) =>
      c.chatsUnread
        ? `${c.chatsUnread} unread`
        : c.chats
          ? `${c.chats} ${pluralize(c.chats, "chat", "chats")}`
          : "No chats yet",
  },
  watch: {
    href: "/watch",
    icon: "circle-play",
    label: "Watch",
    value: (c) => (c.watch ? `${c.watch} ${pluralize(c.watch, "video", "videos")}` : "Nothing yet"),
  },
  memberships: {
    href: "/memberships",
    icon: "award",
    label: "Membership",
    value: (c) => c.plan || "Not a member",
  },
  live: {
    href: "/live",
    icon: "radio",
    label: "Live",
    value: (c) => (c.liveNow ? `${c.liveNow} live now` : "Nothing live"),
  },
  orders: {
    href: "/orders",
    icon: "shopping-bag",
    label: "Orders",
    value: (c) => (c.orders ? `${c.orders} ${pluralize(c.orders, "order", "orders")}` : "No orders yet"),
  },
  qa: {
    href: "/qa",
    icon: "circle-question-mark",
    label: "Q&A",
    value: () => "Ask the organisers",
  },
};

// The design brief calls Home "next event, live, shortcuts"; this is the third, chosen per project in Branded App.
function Shortcuts({
  keys,
  counts,
  onGo,
}: {
  keys: AppSection[];
  counts: ShortcutCounts;
  onGo: (href: Href) => void;
}) {
  const styles = useStyles();
  const items = keys.flatMap((key) => {
    const meta = SHORTCUTS[key];
    return meta ? [{ key, ...meta, valueText: meta.value(counts) }] : [];
  });
  if (!items.length) return null;

  return (
    <View>
      <SectionTitle>Shortcuts</SectionTitle>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.shortcutScroll}
        contentContainerStyle={styles.shortcutRow}
      >
        {items.map((s) => (
          <Pressable
            key={s.key}
            accessibilityRole="button"
            accessibilityLabel={`${s.label}, ${s.valueText}`}
            onPress={() => onGo(s.href)}
            style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}
          >
            <Icon name={s.icon} size={26} strokeWidth={1.5} />
            <View style={styles.shortcutStack}>
              <Text style={styles.shortcutLabel} numberOfLines={1}>
                {s.label}
              </Text>
              <Text style={styles.shortcutValue} numberOfLines={1}>
                {s.valueText}
              </Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

function LiveStrip({ room, onPress }: { room: LiveRoom; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const meta = [room.liveNow > 0 ? `${room.liveNow} watching` : null, room.eventName]
    .filter(Boolean)
    .join(" · ");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${room.name} is live`}
      onPress={onPress}
      style={({ pressed }) => [styles.liveStrip, pressed && styles.pressed]}
    >
      <View style={styles.liveStack}>
        <View style={styles.liveTitleRow}>
          <LiveDot size={7} />
          <Text style={styles.liveTitle} numberOfLines={1}>
            {room.name} is live
          </Text>
        </View>
        {meta ? (
          <Text style={styles.liveMeta} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      <Icon name="chevron-right" size={20} color={colors.foreground} />
    </Pressable>
  );
}

const useStyles = createStyles((colors) => ({
  welcome: {
    ...type.body,
    color: colors.foreground,
  },
  stack: {
    gap: spacing.xxl + spacing.sm,
  },
  pressed: {
    opacity: 0.7,
  },
  todayRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg + 2,
  },
  todayLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  todayTitle: {
    ...type.display,
    color: colors.foreground,
  },
  offlinePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
  },
  offlineText: {
    ...type.caption,
    color: colors.textSecondary,
  },
  hero: {
    // The photo runs edge to edge; the page margin comes back for the countdown under it.
    marginHorizontal: -spacing.gutter,
    backgroundColor: colors.media,
  },
  heroText: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    gap: 4,
    paddingHorizontal: spacing.gutter,
    paddingBottom: spacing.xl,
  },
  heroKicker: {
    ...type.bodyStrong,
    color: colors.onMedia,
  },
  heroName: {
    ...type.hero,
    fontSize: 30,
    lineHeight: 35,
    color: colors.onMedia,
  },
  heroLine: {
    ...type.body,
    color: colors.onMediaMuted,
  },
  heroBody: {
    gap: spacing.lg,
    paddingTop: spacing.lg,
  },
  heroActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  heroPrimary: {
    flex: 1,
  },
  pass: {
    backgroundColor: colors.paper,
    // The edge keeps a white pass visible on the white page.
    borderWidth: 1,
    borderColor: colors.paperBorder,
    borderRadius: radius.xl,
    padding: 22,
    overflow: "hidden",
  },
  passKicker: {
    ...type.label,
    color: colors.paperSecondary,
  },
  passName: {
    ...type.title,
    fontSize: 24,
    lineHeight: 28,
    color: colors.paperForeground,
    marginTop: spacing.sm + 2,
  },
  passLine: {
    ...type.body,
    fontSize: 14,
    lineHeight: 20,
    color: colors.paperMuted,
    marginTop: 6,
  },
  passSeats: {
    marginTop: spacing.lg,
  },
  passRule: {
    marginVertical: spacing.xl - 4,
    marginHorizontal: -22,
  },
  passRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
  },
  passMeta: {
    flex: 1,
    minWidth: 0,
  },
  passMetaLabel: {
    ...type.captionStrong,
    fontSize: 13,
    color: colors.paperMuted,
  },
  passMetaSpaced: {
    marginTop: spacing.md,
  },
  passCode: {
    ...type.mono,
    fontSize: 16,
    lineHeight: 20,
    color: colors.paperForeground,
    marginTop: 2,
  },
  passAttendee: {
    ...type.bodyStrong,
    color: colors.paperForeground,
    marginTop: 2,
  },
  passAction: {
    marginTop: spacing.xl - 4,
  },
  liveStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surfaceCard,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  liveStack: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  liveTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  liveTitle: {
    ...type.subhead,
    flexShrink: 1,
    color: colors.foreground,
  },
  liveMeta: {
    ...type.caption,
    color: colors.textSecondary,
  },
  // Bleed past the screen padding so the row scrolls off both edges.
  shortcutScroll: {
    marginHorizontal: -spacing.gutter,
  },
  shortcutRow: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.gutter,
  },
  shortcut: {
    width: 148,
    height: 132,
    justifyContent: "space-between",
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceCard,
    padding: spacing.lg,
  },
  shortcutStack: {
    gap: 2,
  },
  shortcutLabel: {
    ...type.subhead,
    color: colors.foreground,
  },
  shortcutValue: {
    ...type.caption,
    color: colors.textSecondary,
  },
  viewAllHit: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingVertical: spacing.xs,
    paddingLeft: spacing.sm,
  },
  viewAll: {
    ...type.body,
    color: colors.textSecondary,
  },
  orderTotal: {
    ...type.body,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
}));
