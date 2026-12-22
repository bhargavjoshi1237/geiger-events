import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";

import { ScreenHeader } from "@/components/ScreenHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { ListRow } from "@/components/ui/ListRow";
import { Screen } from "@/components/ui/Screen";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { Segmented } from "@/components/ui/Segmented";
import { SkeletonList } from "@/components/ui/Skeleton";
import { fmtMonthYear, money } from "@/lib/format";
import { ORDER_STATUS, REFUND_STATUS, statusPill } from "@/lib/status";
import type { Tone } from "@/lib/status";
import { usePortalData } from "@/state/data";
import { createStyles, useColors } from "@/theme/theme";
import { spacing, type, type Colors } from "@/theme/tokens";
import type { Order } from "@/types/portal";

const stagger = (i: number) => Math.min(i, 11) * 40;

const STATUS_TABS = [
  { value: "all", label: "All" },
  { value: "confirmed", label: "Confirmed" },
  { value: "refunded", label: "Refunded" },
  { value: "cancelled", label: "Cancelled" },
];

const TONE_COLORS: Record<Tone, keyof Colors> = {
  success: "success",
  danger: "danger",
  info: "info",
  warning: "warning",
  neutral: "mutedForeground",
};

function orderBadge(o: Order) {
  if (o.refund) return statusPill(REFUND_STATUS, o.refund.status);
  return statusPill(ORDER_STATUS, o.status);
}

export default function OrdersScreen() {
  const styles = useStyles();
  const colors = useColors();
  const router = useRouter();
  const { data } = usePortalData();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");

  const orders = useMemo(
    () =>
      [...(data?.orders || [])].sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
      ),
    [data],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (status !== "all" && o.status !== status) return false;
      if (!q) return true;
      return `${o.eventName} ${o.orderCode} ${o.ticket}`.toLowerCase().includes(q);
    });
  }, [orders, query, status]);

  const groups = useMemo(() => {
    const out: { month: string; items: Order[] }[] = [];
    for (const o of filtered) {
      const month = fmtMonthYear(o.createdAt) || "Earlier";
      const last = out[out.length - 1];
      if (last && last.month === month) last.items.push(o);
      else out.push({ month, items: [o] });
    }
    return out;
  }, [filtered]);

  const searched = Boolean(query.trim());
  const tabLabel = STATUS_TABS.find((t) => t.value === status)?.label.toLowerCase() || "";

  return (
    <Screen scroll>
      <ScreenHeader
        title="Orders"
        right={
          <IconButton
            icon={searching ? "x" : "search"}
            label={searching ? "Close search" : "Search orders"}
            variant="plain"
            onPress={() => {
              setSearching((s) => !s);
              setQuery("");
            }}
          />
        }
      />

      {data === null ? (
        <SkeletonList rows={5} />
      ) : !orders.length ? (
        <EmptyState
          icon="shopping-bag"
          title="No orders yet"
          message="Your ticket purchases and receipts will show up here."
        />
      ) : (
        <>
          {searching ? (
            <View style={styles.search}>
              <Input
                leftIcon="search"
                value={query}
                onChangeText={setQuery}
                placeholder="Search orders, events, codes…"
                autoCapitalize="none"
                autoFocus
              />
            </View>
          ) : null}

          <View style={styles.segment}>
            <Segmented options={STATUS_TABS} value={status} onChange={setStatus} />
          </View>

          {!filtered.length ? (
            searched ? (
              <EmptyState
                icon="search"
                title="No matching orders"
                message="Try a different event, order code or ticket name."
                actionLabel="Clear search"
                onAction={() => setQuery("")}
              />
            ) : (
              <EmptyState
                icon="shopping-bag"
                title={`No ${tabLabel} orders`}
                message="Orders with this status will show up here."
                actionLabel="Show all orders"
                onAction={() => setStatus("all")}
              />
            )
          ) : (
            <Animated.View layout={LinearTransition} style={styles.stack}>
              {groups.map((group, gi) => (
                <View key={group.month}>
                  <SectionTitle variant="kicker">{group.month}</SectionTitle>
                  {group.items.map((o, idx) => {
                    const badge = orderBadge(o);
                    return (
                      <Animated.View key={o.id} entering={FadeInDown.delay(stagger(gi + idx)).springify()}>
                        <ListRow
                          title={o.eventName}
                          subtitle={`${o.ticket || "Admission"}${o.quantity > 1 ? ` × ${o.quantity}` : ""} · ${o.orderCode}`}
                          trailing={
                            <View style={styles.trailing}>
                              <Text style={styles.total}>{money(o.total)}</Text>
                              <Text style={[styles.status, { color: colors[TONE_COLORS[badge.tone]] }]} numberOfLines={1}>
                                {badge.label}
                              </Text>
                            </View>
                          }
                          onPress={() => router.push(`/orders/${o.id}`)}
                          divider={idx < group.items.length - 1}
                        />
                      </Animated.View>
                    );
                  })}
                </View>
              ))}
            </Animated.View>
          )}
        </>
      )}
    </Screen>
  );
}

const useStyles = createStyles((colors) => ({
  search: {
    marginBottom: spacing.md,
  },
  segment: {
    marginBottom: spacing.lg + 4,
  },
  stack: {
    gap: spacing.xl,
  },
  trailing: {
    alignItems: "flex-end",
    gap: 3,
  },
  total: {
    ...type.subhead,
    color: colors.foreground,
    fontVariant: ["tabular-nums"],
  },
  status: {
    ...type.caption,
    maxWidth: 110,
  },
}));
