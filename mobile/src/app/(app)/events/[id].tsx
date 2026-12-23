import { useLocalSearchParams, useRouter } from "expo-router";
import type { Href } from "expo-router";
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";

import { Icon } from "@/components/ui/icons";
import { Countdown } from "@/components/Countdown";
import { DetailHero } from "@/components/DetailHero";
import { DetailRow } from "@/components/DetailRow";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { CountBadge } from "@/components/ui/CountBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { ListRow } from "@/components/ui/ListRow";
import { Pill } from "@/components/ui/Pill";
import { LiveDot } from "@/components/ui/LiveDot";
import { Screen } from "@/components/ui/Screen";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { EventDetailSkeleton } from "@/components/ui/Skeleton";
import { buildEventICS, directionsUrl, openDirections, shareEventICS } from "@/lib/calendar";
import { fmtShortDay, isUpcoming, money, pluralize } from "@/lib/format";
import { goBack } from "@/lib/nav_history";
import { seatLines } from "@/lib/seats";
import { REFUND_STATUS, statusPill } from "@/lib/status";
import { usePortalData } from "@/state/data";
import { useColors } from "@/theme/theme";
import { spacing } from "@/theme/tokens";
import type { Entitlement, Ticket } from "@/types/portal";

// Live rooms and recordings only carry an event name, not an id.
const sameEvent = (a: string, b: string) =>
  Boolean(a) && Boolean(b) && a.trim().toLowerCase() === b.trim().toLowerCase();

function mergeEntitlements(tickets: Ticket[]): Entitlement[] {
  const byItem = new Map<string, Entitlement>();
  for (const t of tickets) {
    for (const e of t.entitlements || []) {
      if (e.entitled <= 0) continue;
      const prev = byItem.get(e.itemId);
      if (!prev) {
        byItem.set(e.itemId, { ...e });
        continue;
      }
      byItem.set(e.itemId, {
        ...prev,
        entitled: prev.entitled + e.entitled,
        collected: prev.collected + e.collected,
        remaining: prev.remaining + e.remaining,
      });
    }
  }
  return [...byItem.values()];
}

export default function EventDetailScreen() {
  const colors = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, live, watch, channels } = usePortalData();

  const tickets = useMemo(
    () => (data?.tickets || []).filter((t) => t.eventId === id),
    [data, id],
  );
  const event = tickets[0] || null;
  const eventName = event?.eventName || "";

  const rooms = useMemo(
    () => (live || []).filter((r) => sameEvent(r.eventName, eventName)),
    [live, eventName],
  );
  const recordings = useMemo(
    () => (watch || []).filter((w) => sameEvent(w.eventName, eventName)),
    [watch, eventName],
  );
  const chats = useMemo(
    () => (channels || []).filter((c) => c.eventId === id),
    [channels, id],
  );
  const collectables = useMemo(() => mergeEntitlements(tickets), [tickets]);

  if (data === null) {
    return (
      <Screen scroll>
        <ScreenHeader title="Event" />
        <EventDetailSkeleton />
      </Screen>
    );
  }

  if (!event) {
    return (
      <Screen scroll>
        <ScreenHeader title="Event" />
        <EmptyState
          icon="calendar"
          title="Event not found"
          message="You don't have a ticket for this event anymore."
          actionLabel="Go back"
          onAction={() => goBack()}
        />
      </Screen>
    );
  }

  const when = [event.eventDate ? fmtShortDay(event.eventDate) : "Date TBA", event.eventTime]
    .filter(Boolean)
    .join(" · ");
  const loc = [event.venue, event.address, event.city].filter(Boolean).join(", ");
  const upcoming = isUpcoming(event.eventDate);
  const totalPaid = tickets.reduce((sum, t) => sum + (t.paid ? t.total : 0), 0);
  const totalSeats = tickets.reduce((sum, t) => sum + (t.quantity || 0), 0);
  const passTicket = tickets.find((t) => !t.refund) || event;

  return (
    <Screen scroll>
      <DetailHero navTitle="Event" cover={event.coverUrl} name={event.eventName} meta={[when, event.venue].filter(Boolean).join(" · ")} />

      <View style={styles.actions}>
        <View style={styles.primary}>
          <Button
            title="Show pass"
            icon="qr-code"
            onPress={() => router.push(`/pass/${passTicket.id}` as Href)}
            fullWidth
          />
        </View>
        {buildEventICS(event) ? (
          <IconButton
            icon="calendar"
            label="Add to calendar"
            size={52}
            onPress={() => void shareEventICS(event)}
          />
        ) : null}
        {directionsUrl(event) ? (
          <IconButton
            icon="navigation"
            label="Directions"
            size={52}
            onPress={() => void openDirections(event)}
          />
        ) : null}
      </View>

      {upcoming ? (
        <View style={styles.countdown}>
          <Countdown dateStr={event.eventDate} />
        </View>
      ) : null}

      <View style={styles.card}>
        <DetailRow label="When" value={when} />
        <DetailRow label="Where" value={loc || "To be announced"} />
        <DetailRow label="Organiser" value={event.organizer || "—"} />
        <DetailRow
          label="Admits"
          value={`${totalSeats} ${pluralize(totalSeats, "person", "people")}`}
        />
        <DetailRow
          label="Paid"
          value={totalPaid > 0 ? money(totalPaid) : "Free"}
          divider={false}
        />
      </View>

      <View style={styles.card}>
        <SectionTitle>Your tickets</SectionTitle>
        {tickets.map((t, idx) => {
          const refund = t.refund ? statusPill(REFUND_STATUS, t.refund.status) : null;
          return (
            <ListRow
              key={t.id}
              title={`${t.ticket || "Admission"}${t.quantity > 1 ? ` × ${t.quantity}` : ""}`}
              subtitle={[t.seatLabel ? seatLines(t.seatLabel) : "", t.orderCode].filter(Boolean).join("\n")}
              subtitleLines={0}
              trailing={refund ? <Pill label={refund.label} tone={refund.tone} /> : null}
              onPress={() => router.push(`/tickets/${t.id}`)}
              divider={idx < tickets.length - 1}
            />
          );
        })}
      </View>

      {collectables.length ? (
        <View style={styles.card}>
          <SectionTitle>Collect at the event</SectionTitle>
          {collectables.map((e, idx) => (
            <ListRow
              key={e.itemId}
              title={e.name}
              subtitle={e.remaining <= 0 ? "Collected" : `${e.collected} of ${e.entitled}`}
              trailing={e.remaining <= 0 ? <Icon name="check" size={20} color={colors.success} /> : null}
              divider={idx < collectables.length - 1}
            />
          ))}
        </View>
      ) : null}

      {rooms.length ? (
        <View style={styles.card}>
          <SectionTitle>Live rooms</SectionTitle>
          {rooms.map((r, idx) => (
            <ListRow
              key={r.id}
              title={r.name}
              subtitle={r.openNow ? `Live${r.liveNow > 0 ? ` · ${r.liveNow} watching` : ""}` : r.state || "Not open yet"}
              trailing={r.openNow ? <LiveDot size={8} /> : null}
              onPress={() => router.push(`/live/${r.id}`)}
              divider={idx < rooms.length - 1}
            />
          ))}
        </View>
      ) : null}

      {recordings.length ? (
        <View style={styles.card}>
          <SectionTitle>Recordings</SectionTitle>
          {recordings.map((w, idx) => (
            <ListRow
              key={w.id}
              title={w.name}
              subtitle={[w.session, w.duration].filter(Boolean).join(" · ") || "Recording"}
              onPress={() => router.push(`/watch/${w.id}`)}
              divider={idx < recordings.length - 1}
            />
          ))}
        </View>
      ) : null}

      {chats.length ? (
        <View style={styles.card}>
          <SectionTitle>Chat</SectionTitle>
          {chats.map((c, idx) => (
            <ListRow
              key={c.id}
              title={c.name}
              subtitle={c.lastPreview || c.topic || "No messages yet"}
              trailing={c.unread > 0 ? <CountBadge value={c.unread} /> : null}
              onPress={() => router.push(`/community/${c.id}`)}
              divider={idx < chats.length - 1}
            />
          ))}
        </View>
      ) : null}

      <View style={styles.footer}>
        <Button
          title="Message organiser"
          variant="secondary"
          icon="message-square"
          onPress={() =>
            router.push({
              pathname: "/messages/new",
              params: {
                subject: `Re: ${event.eventName}`,
                orderId: event.id,
                contextLabel: `${event.eventName} · ${event.orderCode}`,
              },
            })
          }
          fullWidth
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  primary: {
    flex: 1,
  },
  countdown: {
    marginBottom: spacing.lg,
  },
  card: {
    marginBottom: spacing.xxl,
  },
  footer: {
    marginTop: spacing.sm,
  },
});
