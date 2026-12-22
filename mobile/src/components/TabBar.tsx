import { LinearGradient } from "expo-linear-gradient";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import React, { createContext } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "@/components/ui/icons";
import { selectionFeedback } from "@/lib/haptics";
import { usePortalData } from "@/state/data";
import { useAppConfig } from "@/state/app_config";
import { createStyles, useColors } from "@/theme/theme";
import { fonts, radius, spacing, type } from "@/theme/tokens";

const BAR_HEIGHT = 64;
const BAR_GAP = spacing.sm;
const FADE = spacing.xl;
// From the bottom safe area to the top of the floating bar.
export const TAB_BAR_HEIGHT = BAR_HEIGHT + BAR_GAP;
export const TAB_BAR_CLEARANCE = TAB_BAR_HEIGHT + FADE;

// True on screens that sit under the tab bar, so Screen knows to leave room for it.
export const TabBarContext = createContext(false);

const TAB_ORDER = ["home", "tickets", "memberships", "inbox", "more"] as const;

const TAB_META: Record<
  string,
  { label: string; icon: IconName }
> = {
  home: { label: "Home", icon: "house" },
  tickets: { label: "Tickets", icon: "credit-card" },
  memberships: { label: "Memberships", icon: "award" },
  inbox: { label: "Inbox", icon: "inbox" },
  more: { label: "More", icon: "menu" },
};

// Routes with no _layout in their folder register under their file path
// ("home/index", "tickets/[id]"), so match on the first segment, not the whole name.
const tabOf = (routeName: string) => routeName.split("/")[0];

export function TabBar({ state, navigation, insets }: BottomTabBarProps) {
  const { counts } = usePortalData();
  const { isOn } = useAppConfig();

  type TabEntry = { tab: (typeof TAB_ORDER)[number]; route: (typeof state.routes)[number] };
  // Home, Tickets, Inbox and More are the app's frame; only Memberships is a section an organiser can switch off.
  const visible = TAB_ORDER.filter((tab) => tab !== "memberships" || isOn("memberships")).map((tab) => {
    const route =
      state.routes.find((r) => r.name === `${tab}/index`) ||
      state.routes.find((r) => r.name === tab);
    return route ? { tab, route } : null;
  }).filter((entry): entry is TabEntry => Boolean(entry));
  const activeTab = tabOf(state.routes[state.index]?.name || "");

  const onTabPress = (name: string) => {
    selectionFeedback();
    navigation.navigate(name);
  };

  return (
    <TabBarFrame bottomInset={insets.bottom}>
      {visible.map(({ tab, route }) => {
        const meta = TAB_META[tab];
        return (
          <TabButton
            key={route.key}
            label={meta.label}
            icon={meta.icon}
            focused={tab === activeTab}
            badge={tab === "inbox" ? counts.inbox || 0 : 0}
            onPress={() => onTabPress(route.name)}
          />
        );
      })}
    </TabBarFrame>
  );
}

// The floating pill both modes share; Control fills it with its own tabs. The page fades out behind it.
export function TabBarFrame({ bottomInset, children }: { bottomInset: number; children: React.ReactNode }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View pointerEvents="box-none" style={[styles.dock, { paddingBottom: bottomInset + BAR_GAP }]}>
      <LinearGradient
        pointerEvents="none"
        colors={[colors.canvasClear, colors.canvasSolid]}
        locations={[0, 0.55]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.bar}>{children}</View>
    </View>
  );
}

type TabButtonProps = {
  label: string;
  icon: IconName;
  focused: boolean;
  badge: number;
  onPress: () => void;
};

export function TabButton({ label, icon, focused, badge, onPress }: TabButtonProps) {
  const styles = useStyles();
  const colors = useColors();
  const tint = focused ? colors.foreground : colors.textTertiary;

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={badge > 0 ? `${label}, ${badge} unread` : label}
      onPress={onPress}
      style={styles.tab}
      hitSlop={4}
    >
      <View style={styles.iconWrap}>
        <Icon name={icon} size={22} color={tint} />
        {badge > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText} numberOfLines={1}>
              {badge > 99 ? "99+" : badge}
            </Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.label, { color: tint }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = createStyles((colors) => ({
  dock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: FADE,
    paddingHorizontal: spacing.gutter,
  },
  bar: {
    height: BAR_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.pill,
    backgroundColor: colors.bar,
    paddingHorizontal: spacing.sm,
    boxShadow: `0px 4px 20px ${colors.shadow}`,
  },
  tab: {
    flex: 1,
    minWidth: 0,
    height: BAR_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  iconWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: -5,
    right: -10,
    minWidth: 17,
    height: 17,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.destructive,
  },
  badgeText: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    lineHeight: 13,
    color: colors.onDestructive,
    fontVariant: ["tabular-nums"],
  },
  label: {
    ...type.micro,
    fontSize: 10.5,
    lineHeight: 13,
  },
}));
