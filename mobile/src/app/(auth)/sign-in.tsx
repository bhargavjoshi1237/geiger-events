import { useIsFocused, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, { FadeInRight, FadeOutLeft } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/ui/icons";
import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import * as auth from "@/lib/auth";
import { useControl } from "@/state/control";
import { useSession } from "@/state/session";
import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";

type Step = "email" | "password" | "setup-prompt" | "check-email" | "no-account";

// The brand slab takes this share of the window; the sheet has the rest.
const HERO_RATIO = 0.38;

const PROMISES = [
  { icon: "qr-code" as const, label: "Scan to get in at the door" },
  { icon: "geiger" as const, label: "Alerts for gate changes and refunds" },
  { icon: "wifi-off" as const, label: "Passes work with no signal" },
];

export default function SignInScreen() {
  const styles = useStyles();
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const focused = useIsFocused();
  const session = useSession();
  const { setMode } = useControl();
  const { error } = useToast();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const submitEmail = async () => {
    if (!email.trim()) return error("Enter the email you bought with.");
    setBusy(true);
    const res = await auth.lookupEmail(email.trim());
    setBusy(false);
    if (!res.ok) return error(res.error);
    if (res.data.exists && res.data.hasPassword) setStep("password");
    else if (res.data.exists) setStep("setup-prompt");
    else setStep("no-account");
  };

  const submitPassword = async () => {
    setBusy(true);
    const res = await auth.login(email.trim(), password);
    setBusy(false);
    if (!res.ok) return error(res.error);
    await session.signIn(res.data.token);
    // Signing in to tickets (even from Control's More tab) makes the attendee app the one that reopens.
    await setMode("attendee");
    if (router.canDismiss()) router.dismissAll();
    router.replace("/(app)/home");
  };

  const sendSetup = async () => {
    setBusy(true);
    await auth.requestSetup(email.trim());
    setBusy(false);
    setStep("check-email");
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior="padding">
      {/* Only while this screen is on top: the Control sign-in opens over it on a light page. */}
      {focused ? <StatusBar style="light" /> : null}
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.hero, { minHeight: height * HERO_RATIO, paddingTop: insets.top + spacing.xl }]}>
          <BrandMark size={36} color={colors.onMedia} />
          <Text style={styles.headline}>
            Your tickets,{"\n"}ready at the door.
          </Text>
        </View>

        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.xl }]}>
          <Text style={styles.lede}>
            Sign in with the email you bought with. Your account already exists.
          </Text>

          <Animated.View
            key={step}
            entering={FadeInRight.duration(220).withInitialValues({ translateX: 12 })}
            exiting={FadeOutLeft.duration(160).withTargetValues({ translateX: -12 })}
            style={styles.step}
          >
          {step === "email" ? (
            <>
              <Input
                leftIcon="mail"
                value={email}
                onChangeText={setEmail}
                placeholder="you@email.com"
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                autoFocus
                onSubmitEditing={submitEmail}
                returnKeyType="go"
              />
              <Button
                title="Continue"
                icon="arrow-right"
                iconPosition="trailing"
                onPress={submitEmail}
                loading={busy}
                fullWidth
              />
            </>
          ) : null}

          {step === "password" ? (
            <>
                <Input
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoComplete="password"
                  autoFocus
                  placeholder="Password"
                  onSubmitEditing={submitPassword}
                  returnKeyType="go"
                  />
              <Button title="Log in" onPress={submitPassword} loading={busy} fullWidth />
              <TextLink label="Forgot password?" onPress={sendSetup} />
            </>
          ) : null}

          {step === "setup-prompt" ? (
            <>
              <Text style={styles.body}>
                Your account <Text style={styles.emphasis}>{email}</Text> needs a password.
                We&apos;ll email you a secure link to set one.
              </Text>
              <Button title="Email me a set-up link" onPress={sendSetup} loading={busy} fullWidth />
              <TextLink label="Use another email" onPress={() => setStep("email")} />
            </>
          ) : null}

          {step === "check-email" ? (
            <>
              <Icon name="mail" size={34} strokeWidth={1.5} color={colors.foreground} />
              <Text style={styles.body}>
                If <Text style={styles.emphasis}>{email}</Text> has an account, a link is on its
                way. Check your inbox to set your password.
              </Text>
              <TextLink label="Use another email" onPress={() => setStep("email")} />
            </>
          ) : null}

          {step === "no-account" ? (
            <>
              <Text style={styles.body}>
                We couldn&apos;t find an account for <Text style={styles.emphasis}>{email}</Text>.
                Buy a ticket to any event and your account is created automatically.
              </Text>
              <TextLink label="Try another email" onPress={() => setStep("email")} />
            </>
            ) : null}
          </Animated.View>

          <View style={styles.teamLink}>
            <TextLink
              label="On an event team? Sign in to Control"
              onPress={() => router.push("/team-sign-in")}
            />
          </View>

          <View style={styles.promises}>
            {PROMISES.map((p) => (
              <View key={p.label} style={styles.promise}>
                <Icon name={p.icon} size={20} color={colors.foreground} />
                <Text style={styles.promiseLabel}>{p.label}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={styles.link}
    >
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

const useStyles = createStyles((colors) => ({
  flex: {
    flex: 1,
    backgroundColor: colors.media,
  },
  scroll: {
    flexGrow: 1,
  },
  hero: {
    justifyContent: "space-between",
    gap: spacing.xl,
    paddingHorizontal: spacing.gutter,
    paddingBottom: spacing.xl,
  },
  sheet: {
    flexGrow: 1,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.xxl,
  },
  headline: {
    ...type.hero,
    color: colors.onMedia,
  },
  lede: {
    ...type.body,
    fontSize: 16,
    lineHeight: 23,
    color: colors.foreground,
  },
  step: {
    gap: spacing.md,
    marginTop: spacing.xl,
  },
  body: {
    ...type.body,
    color: colors.mutedForeground,
  },
  emphasis: {
    ...type.bodyStrong,
    color: colors.foreground,
  },
  link: {
    alignSelf: "flex-start",
    paddingVertical: spacing.xs,
  },
  teamLink: {
    marginTop: spacing.xl,
  },
  linkText: {
    ...type.label,
    color: colors.foreground,
    textDecorationLine: "underline",
  },
  promises: {
    gap: spacing.lg,
    marginTop: "auto",
    paddingTop: spacing.xxl,
  },
  promise: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  promiseLabel: {
    ...type.body,
    color: colors.textSecondary,
  },
}));
