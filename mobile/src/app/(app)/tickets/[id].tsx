import { Image } from "expo-image";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import type { Href } from "expo-router";
import React, { useCallback, useState } from "react";
import { BackHandler, Text, View } from "react-native";

import { Icon } from "@/components/ui/icons";
import { DetailHero } from "@/components/DetailHero";
import { DetailRow } from "@/components/DetailRow";
import { RefundSheet } from "@/components/RefundSheet";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SeatBlock } from "@/components/SeatBlock";
import { ShareTicketSheet } from "@/components/ShareTicketSheet";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { ListRow } from "@/components/ui/ListRow";
import { Pill } from "@/components/ui/Pill";
import { Screen } from "@/components/ui/Screen";
import { SkeletonList } from "@/components/ui/Skeleton";
import { directionsUrl, openDirections } from "@/lib/calendar";
import { fmtDateTime, fmtShortDay, money } from "@/lib/format";
import { goBack } from "@/lib/nav_history";
import { REFUND_STATUS, statusPill } from "@/lib/status";
import { usePortalData } from "@/state/data";
import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";
import type { Entitlement, Order } from "@/types/portal";

function addonLabel(o: Record<string, unknown>): string {
  const name = typeof o.name === "string" ? o.name : typeof o.label === "string" ? o.label : "";
  return name || JSON.stringify(o);
}

function pushMessage(router: ReturnType<typeof useRouter>, order: Order) {
  router.push({
    pathname: "/messages/new",
    params: {
      subject: order.eventName ? `Re: ${order.eventName}` : "",
      orderId: order.id,
      contextLabel: `${order.eventName || "Order"} · ${order.orderCode || ""}`,
    },
  });
}

export default function TicketDetailScreen() {
  const styles = useStyles();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data } = usePortalData();
  const [refunding, setRefunding] = useState(false);
  const [sharing, setSharing] = useState(false);

  const ticket = data?.tickets?.find((t) => t.id === id);
  const loading = data === null;

  // Hardware back should match the in-app back: ticket list, not the previous tab.
  // Let open sheets close themselves first (Modal onRequestClose).
  useFocusEffect(
    useCallback(() => {
      if (refunding || sharing) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        goBack("/(app)/tickets" as Href);
        return true;
      });
      return () => sub.remove();
    }, [refunding, sharing]),
  );

  if (loading) {
    return (
      <Screen scroll>
        <ScreenHeader title="Ticket" />
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  if (!ticket) {
    return (
      <Screen scroll>
        <ScreenHeader title="Ticket" />
        <EmptyState
          icon="credit-card"
          title="Ticket not found"
          message="This ticket isn't on your account anymore."
          actionLabel="Go back"
          onAction={() => goBack()}
        />
      </Screen>
    );
  }

  const loc = [ticket.venue, ticket.address, ticket.city].filter(Boolean).join(", ");
  const when = [ticket.eventDate ? fmtShortDay(ticket.eventDate) : "Date TBA", ticket.eventTime]
    .filter(Boolean)
    .join(" · ");
  const canRefund = !ticket.refund && ticket.paid && ticket.status === "confirmed";
  const collectables = (ticket.entitlements || []).filter((e) => e.entitled > 0);

  return (
    <Screen scroll>
      <DetailHero
        navTitle="Ticket"
        cover={ticket.coverUrl}
        kicker={`${ticket.ticket || "Admission"}${ticket.quantity > 1 ? ` × ${ticket.quantity}` : ""}`}
        name={ticket.eventName}
        meta={when}
        onBack={() => goBack("/(app)/tickets" as Href)}
      />

      {ticket.seats?.length ? (
        <View style={styles.seats}>
          <SeatBlock seats={ticket.seats} />
        </View>
      ) : null}

      <View style={styles.actions}>
        <View style={styles.primary}>
          <Button
            title="Show pass"
            icon="qr-code"
            onPress={() => router.push(`/pass/${ticket.id}` as Href)}
            fullWidth
          />
        </View>
        <IconButton
          icon="share"
          label="Share"
          size={52}
          onPress={() => setSharing(true)}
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

      <View style={styles.card}>
        <DetailRow label="When" value={when} />
        <DetailRow label="Where" value={loc || "To be announced"} />
        <DetailRow label="Attendee" value={ticket.buyerName || ticket.buyerEmail} />
        <DetailRow label="Organiser" value={ticket.organizer || "—"} />
        <DetailRow label="Paid" value={ticket.paid ? money(ticket.total) : "Free"} />
        <DetailRow label="Order" value={ticket.orderCode} mono divider={false} />
      </View>

      {ticket.eventId ? (
        <View style={styles.card}>
          <ListRow
            title="Event details"
            subtitle="Rooms, recordings, chat and everything you hold"
            onPress={() => router.push(`/events/${ticket.eventId}` as Href)}
            divider={false}
          />
        </View>
      ) : null}

      {collectables.length ? (
        <View style={[styles.card, styles.cardPadded]}>
          <Text style={styles.cardTitle}>Collect at the event</Text>
          <Text style={styles.cardHint}>Show the pass at the desk to pick these up.</Text>
          {collectables.map((e) => (
            <EntitlementRow key={e.allocationId} e={e} />
          ))}
        </View>
      ) : null}

      {ticket.offerings?.length || ticket.purchasables?.length ? (
        <View style={[styles.card, styles.cardPadded]}>
          <Text style={styles.cardTitle}>Add-ons</Text>
          {ticket.offerings?.map((o, i) => (
            <Text key={`o-${i}`} style={styles.addonLine}>
              {addonLabel(o)}
            </Text>
          ))}
          {ticket.purchasables?.map((p, i) => {
            const name = typeof p.name === "string" ? p.name : "Add-on";
            const qty = typeof p.quantity === "number" ? p.quantity : 0;
            const total = typeof p.total === "number" ? p.total : 0;
            return (
              <View key={`p-${i}`} style={styles.addonRow}>
                <Text style={styles.addonLine}>
                  {name}
                  {qty > 1 ? ` × ${qty}` : ""}
                </Text>
                {total > 0 ? <Text style={styles.addonTotal}>{money(total)}</Text> : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {ticket.refund ? (
        <View style={[styles.card, styles.cardPadded]}>
          <View style={styles.refundHead}>
            <Text style={styles.cardTitle}>Refund</Text>
            <Pill
              label={statusPill(REFUND_STATUS, ticket.refund.status).label}
              tone={statusPill(REFUND_STATUS, ticket.refund.status).tone}
            />
          </View>
          {ticket.refund.reason ? (
            <Text style={styles.refundReason}>“{ticket.refund.reason}”</Text>
          ) : null}
          <Text style={styles.refundMeta}>Requested {fmtDateTime(ticket.refund.createdAt)}</Text>
        </View>
      ) : null}

      <View style={styles.footerActions}>
        <View style={styles.footerHalf}>
          <Button
            title="Message"
            variant="secondary"
            icon="message-square"
            onPress={() => pushMessage(router, ticket)}
            fullWidth
          />
        </View>
        {canRefund ? (
          <View style={styles.footerHalf}>
            <Button
              title="Refund"
              variant="secondary"
              icon="rotate-ccw"
              onPress={() => setRefunding(true)}
              fullWidth
            />
          </View>
        ) : null}
      </View>

      <RefundSheet visible={refunding} onClose={() => setRefunding(false)} orderId={ticket.id} />
      <ShareTicketSheet ticket={ticket} visible={sharing} onClose={() => setSharing(false)} />
    </Screen>
  );
}

function EntitlementRow({ e }: { e: Entitlement }) {
  const styles = useStyles();
  const colors = useColors();
  const done = e.remaining <= 0;
  return (
    <View style={styles.entRow}>
      {e.imageUrl ? (
        <Image source={{ uri: e.imageUrl }} contentFit="cover" transition={200} style={styles.entImage} />
      ) : (
        <View style={[styles.entImage, styles.entImageFallback]}>
          <Icon name="package" size={17} color={colors.textTertiary} />
        </View>
      )}
      <View style={styles.entStack}>
        <Text style={styles.entName} numberOfLines={1}>
          {e.name} · {done ? "collected" : `${e.collected} of ${e.entitled}`}
        </Text>
        {e.periodLabel || e.blockedReason ? (
          <Text style={styles.entMeta} numberOfLines={1}>
            {e.blockedReason || e.periodLabel}
          </Text>
        ) : null}
      </View>
      {done ? <Icon name="check" size={17} color={colors.success} /> : null}
    </View>
  );
}

// Refund status colour comes from the Pill; this screen only owns layout.
const useStyles = createStyles((colors) => ({
  seats: {
    marginBottom: spacing.lg,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  primary: {
    flex: 1,
  },
  card: {
    marginBottom: spacing.xl,
  },
  cardPadded: {
    gap: spacing.sm,
  },
  cardTitle: {
    ...type.heading,
    color: colors.foreground,
  },
  cardHint: {
    ...type.body,
    fontSize: 14,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  entRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  entImage: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    overflow: "hidden",
  },
  entImageFallback: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceCard,
  },
  entStack: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  entName: {
    ...type.body,
    fontSize: 14,
    color: colors.foreground,
  },
  entMeta: {
    ...type.caption,
    color: colors.textSecondary,
  },
  addonLine: {
    ...type.body,
    fontSize: 14,
    color: colors.mutedForeground,
  },
  addonRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  addonTotal: {
    ...type.label,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  refundHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  refundReason: {
    ...type.body,
    fontSize: 14,
    color: colors.mutedForeground,
  },
  refundMeta: {
    ...type.caption,
    color: colors.textSecondary,
  },
  footerActions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  footerHalf: {
    flex: 1,
  },
}));
