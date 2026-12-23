import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Icon } from "@/components/ui/icons";
import { DetailHero } from "@/components/DetailHero";
import { DetailRow } from "@/components/DetailRow";
import { RefundSheet } from "@/components/RefundSheet";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pill } from "@/components/ui/Pill";
import { Screen } from "@/components/ui/Screen";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { SkeletonList } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { fmtDate, fmtDateTime, mixedLines, money, pluralize } from "@/lib/format";
import { goBack } from "@/lib/nav_history";
import { seatLines } from "@/lib/seats";
import { ORDER_STATUS, REFUND_STATUS, statusPill } from "@/lib/status";
import { usePortalData } from "@/state/data";
import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";
import type { Order } from "@/types/portal";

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

function addonLabel(o: Record<string, unknown>): string {
  const name = typeof o.name === "string" ? o.name : typeof o.label === "string" ? o.label : "";
  return name || JSON.stringify(o);
}

function amount(row: Record<string, unknown> | null): number {
  return row && typeof row.amount === "number" ? row.amount : 0;
}

export default function OrderDetailScreen() {
  const styles = useStyles();
  const colors = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data } = usePortalData();
  const { success } = useToast();
  const [refunding, setRefunding] = useState(false);

  const order = data?.orders?.find((o) => o.id === id);
  const loading = data === null;

  if (loading) {
    return (
      <Screen scroll>
        <ScreenHeader title="Order" />
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  if (!order) {
    return (
      <Screen scroll>
        <ScreenHeader title="Order" />
        <EmptyState
          icon="file-text"
          title="Order not found"
          message="This receipt isn't on your account anymore."
          actionLabel="Go back"
          onAction={() => goBack()}
        />
      </Screen>
    );
  }

  const copyCode = async () => {
    await Clipboard.setStringAsync(order.orderCode);
    success("Order code copied.");
  };

  const canRefund = !order.refund && order.paid && order.status === "confirmed";
  const status = statusPill(ORDER_STATUS, order.status);

  return (
    <Screen scroll>
      <DetailHero navTitle="Receipt" cover={order.coverUrl} name={order.eventName} meta={`Order ${order.orderCode}`} />

      <View style={styles.receipt}>
        <View style={styles.receiptHead}>
          <Text style={styles.receiptKicker}>Summary</Text>
          <Pill label={status.label} tone={status.tone} variant="outline" />
        </View>

        <View style={styles.lines}>
          {/* Mixed tickets show their full price, as the early bird line below takes the saving off. */}
          {mixedLines(order)?.map((line) => (
            <Line key={line.ticketId} label={`${line.name} × ${line.qty}`} value={money(line.price * line.qty)} />
          )) ?? (
            <Line
              label={`${order.ticket || "Admission"} × ${order.quantity}`}
              value={money(order.unitPrice * order.quantity)}
            />
          )}
          {order.offerings?.map((o, i) => (
            <Line key={`o-${i}`} label={addonLabel(o)} value="" />
          ))}
          {order.purchasables?.map((p, i) => {
            const name = typeof p.name === "string" ? p.name : "Add-on";
            const qty = typeof p.quantity === "number" ? p.quantity : 0;
            const total = typeof p.total === "number" ? p.total : 0;
            return (
              <Line
                key={`p-${i}`}
                label={qty > 1 ? `${name} × ${qty}` : name}
                value={total > 0 ? money(total) : ""}
              />
            );
          })}
          {order.discount ? (
            <Line
              label={`Discount${typeof order.discount.code === "string" ? ` (${order.discount.code})` : ""}`}
              value={`−${money(amount(order.discount))}`}
              success
            />
          ) : null}
          {order.earlybird && amount(order.earlybird) > 0 ? (
            <Line label="Early bird" value={`−${money(amount(order.earlybird))}`} success />
          ) : null}
          {order.donation && amount(order.donation) > 0 ? (
            <Line
              label={`Donation${typeof order.donation.cause === "string" && order.donation.cause ? ` · ${order.donation.cause}` : ""}`}
              value={money(amount(order.donation))}
            />
          ) : null}
          {order.group && typeof order.group.size === "number" && order.group.size > 0 ? (
            <Line label="Group order" value={`1 of ${order.group.size}`} />
          ) : null}
          {order.bundle ? (
            <View style={styles.bundle}>
              <Text style={styles.bundleTitle}>
                Bundle{typeof order.bundle.name === "string" ? ` · ${order.bundle.name}` : ""}
              </Text>
              {Array.isArray(order.bundle.items)
                ? order.bundle.items.map((it, i) => {
                    const item = it as Record<string, unknown>;
                    const name = typeof item.name === "string" ? item.name : "Ticket";
                    const qty = typeof item.qty === "number" ? item.qty : 0;
                    return (
                      <Text key={i} style={styles.bundleItem}>
                        {name}
                        {qty > 1 ? ` × ${qty}` : ""}
                      </Text>
                    );
                  })
                : null}
            </View>
          ) : null}
        </View>

        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Total paid</Text>
          <Text style={styles.totalValue}>{money(order.total)}</Text>
        </View>
      </View>

      <SectionTitle>Details</SectionTitle>
      <View style={styles.card}>
        <DetailRow label="Buyer" value={order.buyerName || "—"} />
        <DetailRow label="Email" value={order.buyerEmail || "—"} />
        <DetailRow label="Payment" value={order.paid ? "Paid" : "Free"} />
        <DetailRow label="Purchased" value={fmtDateTime(order.createdAt)} />
        <DetailRow
          label="Event date"
          value={order.eventDate ? fmtDate(order.eventDate) : "TBA"}
        />
        {order.seatLabel ? (
          <DetailRow
            label={pluralize(order.seats?.length ?? 1, "Seat", "Seats")}
            value={seatLines(order.seatLabel)}
            valueLines={0}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy order code"
          onPress={copyCode}
          style={({ pressed }) => [styles.copyRow, pressed && styles.pressed]}
        >
          <Text style={styles.copyLabel}>Order code</Text>
          <View style={styles.copyValue}>
            <Text style={styles.copyCode}>{order.orderCode}</Text>
            <Icon name="copy" size={15} color={colors.textSecondary} />
          </View>
        </Pressable>
      </View>

      {order.refund ? (
        <View style={[styles.card, styles.cardPadded]}>
          <View style={styles.refundHead}>
            <Text style={styles.refundTitle}>Refund</Text>
            <Pill
              label={statusPill(REFUND_STATUS, order.refund.status).label}
              tone={statusPill(REFUND_STATUS, order.refund.status).tone}
            />
          </View>
          {order.refund.reason ? (
            <Text style={styles.refundReason}>“{order.refund.reason}”</Text>
          ) : null}
          <Text style={styles.refundMeta}>
            {money(order.refund.amount)} · requested {fmtDateTime(order.refund.createdAt)}
          </Text>
        </View>
      ) : canRefund ? (
        <View style={[styles.card, styles.cardPadded]}>
          <Text style={styles.refundTitle}>Request a refund</Text>
          <Text style={styles.refundHint}>
            The organiser reviews this. You keep your ticket until they approve it.
          </Text>
          <Button
            title="Request refund"
            variant="secondary"
            icon="rotate-ccw"
            onPress={() => setRefunding(true)}
            fullWidth
          />
        </View>
      ) : null}

      <Button
        title="Message organiser"
        variant="secondary"
        icon="message-square"
        onPress={() => pushMessage(router, order)}
        fullWidth
      />

      <RefundSheet visible={refunding} onClose={() => setRefunding(false)} orderId={order.id} />
    </Screen>
  );
}

function Line({ label, value, success }: { label: string; value: string; success?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.line}>
      <Text style={[styles.lineLabel, success && styles.lineSuccess]}>{label}</Text>
      {value ? (
        <Text style={[styles.lineValue, success && styles.lineSuccess]}>{value}</Text>
      ) : null}
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  receipt: {
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.xxl,
  },
  receiptHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingTop: spacing.lg,
  },
  receiptKicker: {
    ...type.subhead,
    color: colors.foreground,
  },
  lines: {
    gap: spacing.md,
    paddingVertical: spacing.lg,
  },
  line: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  lineLabel: {
    ...type.body,
    fontSize: 14,
    flexShrink: 1,
    color: colors.textSecondary,
  },
  lineValue: {
    ...type.body,
    fontSize: 14,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  lineSuccess: {
    color: colors.success,
  },
  bundle: {
    gap: 3,
  },
  bundleTitle: {
    ...type.caption,
    color: colors.textSecondary,
  },
  bundleItem: {
    ...type.caption,
    color: colors.foreground,
  },
  totalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderStrong,
    paddingVertical: spacing.lg,
  },
  totalLabel: {
    ...type.subhead,
    color: colors.foreground,
  },
  totalValue: {
    ...type.title,
    fontSize: 20,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  card: {
    marginBottom: spacing.xl,
  },
  cardPadded: {
    gap: spacing.md,
  },
  copyRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: spacing.lg,
  },
  pressed: {
    opacity: 0.6,
  },
  copyLabel: {
    ...type.body,
    color: colors.textSecondary,
  },
  copyValue: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  copyCode: {
    ...type.mono,
    color: colors.foreground,
  },
  refundHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  refundTitle: {
    ...type.heading,
    color: colors.foreground,
  },
  refundHint: {
    ...type.caption,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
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
}));
