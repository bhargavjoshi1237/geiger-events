import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  FadeInUp,
  FadeOutUp,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, type IconName } from "@/components/ui/icons";
import { errorFeedback, successFeedback, tapFeedback } from "@/lib/haptics";
import { createStyles, ThemeScope, useColors } from "@/theme/theme";
import { radius, spacing, timing, type, type Colors } from "@/theme/tokens";

const TOAST_DURATION = 3200;
const MAX_TOASTS = 3;

type ToastKind = "success" | "error" | "info";

type ToastAction = {
  label: string;
  onPress: () => void;
};

// persistent: stays until acted on or dismissed, and is the last to be pushed out by newer toasts.
export type ToastOptions = {
  action?: ToastAction;
  persistent?: boolean;
};

type Toast = {
  id: number;
  kind: ToastKind;
  message: string;
  action?: ToastAction;
  persistent: boolean;
};

type ToastContextValue = {
  success: (message: string, options?: ToastOptions) => void;
  error: (message: string, options?: ToastOptions) => void;
  info: (message: string, options?: ToastOptions) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

const KIND_ICON: Record<ToastKind, IconName> = {
  success: "circle-check",
  error: "circle-alert",
  info: "info",
};

const KIND_COLOR: Record<ToastKind, keyof Colors> = {
  success: "success",
  error: "danger",
  info: "info",
};

// Over the cap, the oldest transient toast goes first so a pending action survives a burst.
function capToasts(list: Toast[]): Toast[] {
  const next = [...list];
  while (next.length > MAX_TOASTS) {
    const transient = next.map((t) => t.persistent).lastIndexOf(false);
    next.splice(transient === -1 ? next.length - 1 : transient, 1);
  }
  return next;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const insets = useSafeAreaInsets();

  const dismiss = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t) {
      clearTimeout(t);
      timers.current.delete(id);
    }
    setToasts((list) => list.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, message: string, options: ToastOptions = {}) => {
      const id = ++nextId.current;
      const persistent = Boolean(options.persistent);
      setToasts((list) =>
        capToasts([{ id, kind, message, action: options.action, persistent }, ...list]),
      );
      if (!persistent) timers.current.set(id, setTimeout(() => dismiss(id), TOAST_DURATION));
      if (kind === "success") successFeedback();
      else if (kind === "error") errorFeedback();
      else tapFeedback();
    },
    [dismiss],
  );

  const value = useMemo(
    () => ({
      success: (m: string, o?: ToastOptions) => push("success", m, o),
      error: (m: string, o?: ToastOptions) => push("error", m, o),
      info: (m: string, o?: ToastOptions) => push("info", m, o),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <View
        pointerEvents="box-none"
        style={[styles.stack, { top: insets.top + spacing.md }]}
      >
        {/* Dark in both themes, so it stands off a white page as well as a dark one. */}
        <ThemeScope scheme="dark">
          {toasts.map((toast) => (
            <ToastRow key={toast.id} toast={toast} onDismiss={() => dismiss(toast.id)} />
          ))}
        </ThemeScope>
      </View>
    </ToastContext.Provider>
  );
}

function ToastRow({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const offsetYRef = useSharedValue(0);
  const pan = Gesture.Pan()
    .activeOffsetY([-12, 12])
    .onUpdate((e) => {
      offsetYRef.value = Math.max(-200, e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY < -40 || e.velocityY < -500) {
        runOnJS(onDismiss)();
      } else {
        // Settle back flat rather than springing past the resting position.
        offsetYRef.value = withTiming(0, { duration: timing.fast });
      }
    });

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offsetYRef.value }],
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        entering={FadeInUp.duration(timing.base)}
        exiting={FadeOutUp.duration(timing.fast)}
        style={[styles.toast, animStyle]}
      >
        <Icon name={KIND_ICON[toast.kind]} size={16} color={colors[KIND_COLOR[toast.kind]]} />
        <Text style={styles.message} numberOfLines={3}>
          {toast.message}
        </Text>
        {toast.action ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={toast.action.label}
            hitSlop={12}
            onPress={() => {
              tapFeedback();
              onDismiss();
              toast.action?.onPress();
            }}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <Text style={styles.actionText}>{toast.action.label}</Text>
          </Pressable>
        ) : null}
        {toast.persistent ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            hitSlop={12}
            onPress={() => {
              tapFeedback();
              onDismiss();
            }}
            style={({ pressed }) => pressed && styles.pressed}
          >
            <Icon name="x" size={16} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within a ToastProvider");
  return ctx;
}

const useStyles = createStyles((colors) => ({
  stack: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.gutter,
    zIndex: 100,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceDialog,
    borderRadius: radius.md,
    paddingVertical: spacing.md + 2,
    paddingHorizontal: spacing.lg,
    maxWidth: 440,
  },
  message: {
    flexShrink: 1,
    ...type.label,
    color: colors.foreground,
  },
  action: {
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  actionText: {
    ...type.labelStrong,
    color: colors.primaryForeground,
  },
  pressed: {
    opacity: 0.6,
  },
}));
