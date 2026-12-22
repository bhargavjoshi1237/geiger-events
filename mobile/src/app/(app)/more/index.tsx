import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import React, { useState } from "react";
import { Linking, Text, View } from "react-native";

import { DarkModeRow } from "@/components/DarkModeRow";
import { ModeSwitch } from "@/components/ModeSwitch";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { CountBadge } from "@/components/ui/CountBadge";
import { ListGroup } from "@/components/ui/ListGroup";
import { ListRow } from "@/components/ui/ListRow";
import { Screen } from "@/components/ui/Screen";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { Sheet } from "@/components/ui/Sheet";
import { Switch } from "@/components/ui/Switch";
import { teamOrgsLabel } from "@/lib/control_hint";
import { firstName, pluralize } from "@/lib/format";
import { SUITE_ORIGIN } from "@/lib/team_auth";
import { useModeSwitch } from "@/lib/use_mode_switch";
import { usePushToggle } from "@/lib/use_push_settings";
import { useControl } from "@/state/control";
import { useAppConfig } from "@/state/app_config";
import { usePortalData } from "@/state/data";
import { useSession } from "@/state/session";
import { createStyles } from "@/theme/theme";
import { spacing, type } from "@/theme/tokens";

type MoreRow = { key: string; title: string; trailing?: React.ReactNode; href: Href };

const when = (on: boolean, row: MoreRow): MoreRow[] => (on ? [row] : []);

export default function MoreScreen() {
  const styles = useStyles();
  const router = useRouter();
  const { counts, data } = usePortalData();
  const { isOn } = useAppConfig();
  const { member, signOut } = useSession();
  const push = usePushToggle();
  const [confirmOut, setConfirmOut] = useState(false);

  const activePlan = (data?.memberships || []).find((m) => m.status === "Active");

  const library: MoreRow[] = [
    ...when(isOn("memberships"), {
      key: "memberships",
      title: "Memberships",
      trailing: activePlan ? <Trailing label={activePlan.planName} /> : null,
      href: "/memberships",
    }),
    ...when(isOn("orders"), {
      key: "orders",
      title: "Orders & receipts",
      trailing: counts.orders ? <Trailing label={String(counts.orders)} /> : null,
      href: "/orders",
    }),
    ...when(isOn("watch"), {
      key: "watch",
      title: "Watch library",
      trailing: counts.watch ? <Trailing label={String(counts.watch)} /> : null,
      href: "/watch",
    }),
    ...when(isOn("qa"), { key: "qa", title: "Q&A threads", href: "/qa" }),
  ];

  const conversations: MoreRow[] = [
    ...when(isOn("community"), {
      key: "community",
      title: "Group chats",
      trailing: counts.chats ? <CountBadge value={counts.chats} /> : null,
      href: "/community",
    }),
    ...when(isOn("messages"), {
      key: "messages",
      title: "Organiser messages",
      trailing: counts.messages ? <CountBadge value={counts.messages} /> : null,
      href: "/messages",
    }),
    ...when(isOn("notifications"), {
      key: "notifications",
      title: "Updates",
      trailing: counts.notifications ? <CountBadge value={counts.notifications} /> : null,
      href: "/notifications",
    }),
  ];

  return (
    <Screen scroll>
      <View style={styles.profile}>
        <Avatar name={member?.name} email={member?.email} size={88} />
        <View style={styles.profileText}>
          <Text style={styles.profileName} numberOfLines={1}>
            {member?.name || firstName(member?.name, member?.email)}
          </Text>
          <Text style={styles.profileEmail} numberOfLines={1}>
            {member?.email}
          </Text>
        </View>
        <View style={styles.profileAction}>
          <Button title="Edit profile" variant="secondary" size="sm" onPress={() => router.push("/account")} />
        </View>
      </View>

      <TeamEntry />
      <RowGroup title="Your library" rows={library} onGo={(href) => router.push(href)} />
      <RowGroup title="Conversations" rows={conversations} onGo={(href) => router.push(href)} />

      <ListGroup title="Settings" style={styles.group}>
        <DarkModeRow />
        <ListRow
          title="Push notifications"
          subtitle={
            push.unsupported
              ? "Not available on this device or build"
              : "Gate changes, refunds and going-live alerts"
          }
          trailing={
            <Switch
              value={push.pushOn}
              onValueChange={(next) => void push.toggle(next)}
              label="Push notifications"
              disabled={push.busy || push.unsupported}
            />
          }
        />
        <ListRow
          title="Notification settings"
          subtitle="Choose what you're notified about"
          onPress={() => router.push("/account/notifications" as Href)}
        />
        <ListRow title="Password & sessions" onPress={() => router.push("/account/change-password")} />
        <ListRow title="Sign out" onPress={() => setConfirmOut(true)} chevron={false} divider={false} />
      </ListGroup>

      <Sheet visible={confirmOut} onClose={() => setConfirmOut(false)} title="Sign out?">
        <View style={styles.sheetBody}>
          <Text style={styles.sheetText}>You&apos;ll need to sign in again to get back in.</Text>
          <View style={styles.sheetActions}>
            <Button title="Cancel" variant="ghost" onPress={() => setConfirmOut(false)} />
            <Button
              title="Sign out"
              variant="destructive"
              onPress={() => {
                setConfirmOut(false);
                void signOut();
              }}
            />
          </View>
        </View>
      </Sheet>
    </Screen>
  );
}

// Always present so an organiser can reach Control even when detection misses them (a different dashboard email, a failed check).
function TeamEntry() {
  const styles = useStyles();
  const router = useRouter();
  const { teamStatus, hint, profile } = useControl();
  const { toControl } = useModeSwitch();

  const count = profile?.projects.length ?? 0;
  const signedIn = teamStatus === "signedIn";

  return (
    <View style={styles.teamBlock}>
      <SectionTitle variant="kicker">Mode</SectionTitle>
      <ModeSwitch
        active="attendee"
        attendee={{ icon: "ticket", title: "My tickets", detail: "Passes, orders and chats" }}
        control={
          signedIn
            ? {
                icon: "shield",
                title: "Control",
                detail: count ? `Run ${count} ${pluralize(count, "project", "projects")}` : "Run your events",
                onPress: () => void toControl(),
              }
            : {
                icon: "shield",
                title: "Control",
                detail: hint?.team.available ? `On the team at ${teamOrgsLabel(hint)}` : "For organisers and staff",
                onPress: () => router.push("/team-sign-in"),
              }
        }
      />
      {hint?.team.invited ? (
        <ListRow
          title="Team invitation waiting"
          subtitle="Accept it on geiger.studio, then sign in to Control here"
          onPress={() => void Linking.openURL(SUITE_ORIGIN)}
          divider={false}
        />
      ) : null}
    </View>
  );
}

// An organiser can switch every row of a group off, so an empty group renders nothing.
function RowGroup({ title, rows, onGo }: { title: string; rows: MoreRow[]; onGo: (href: Href) => void }) {
  const styles = useStyles();
  if (!rows.length) return null;
  return (
    <ListGroup title={title} style={styles.group}>
      {rows.map((row, i) => (
        <ListRow
          key={row.key}
          title={row.title}
          trailing={row.trailing}
          onPress={() => onGo(row.href)}
          divider={i < rows.length - 1}
        />
      ))}
    </ListGroup>
  );
}

function Trailing({ label }: { label: string }) {
  const styles = useStyles();
  return (
    <Text style={styles.trailing} numberOfLines={1}>
      {label}
    </Text>
  );
}

const useStyles = createStyles((colors) => ({
  teamBlock: {
    marginBottom: spacing.xxl,
  },
  profile: {
    alignItems: "center",
    gap: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  profileText: {
    maxWidth: "100%",
    gap: 2,
  },
  profileAction: {
    alignItems: "center",
  },
  profileName: {
    ...type.title,
    textAlign: "center",
    color: colors.foreground,
  },
  profileEmail: {
    ...type.body,
    textAlign: "center",
    color: colors.textSecondary,
  },
  group: {
    marginBottom: spacing.xxl,
  },
  trailing: {
    ...type.body,
    maxWidth: 140,
    color: colors.textSecondary,
  },
  sheetBody: {
    gap: spacing.lg,
  },
  sheetText: {
    ...type.body,
    color: colors.textSecondary,
  },
  sheetActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
}));
