import React, { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  FadeIn,
  interpolate,
  runOnJS,
  SlideInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { createStyles } from "@/theme/theme";
import { radius, spacing, spring, timing, type } from "@/theme/tokens";

const DISMISS_DISTANCE = 140;
const DISMISS_VELOCITY = 900;

type SheetProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  snapToContent?: boolean;
};

export function Sheet({ visible, onClose, title, children, snapToContent = true }: SheetProps) {
  const insets = useSafeAreaInsets();
  // Remount the gesture subtree on every open so drag offsets start fresh.
  const [openCount, setOpenCount] = useState(0);
  const wasVisible = useRef(false);
  useEffect(() => {
    if (visible && !wasVisible.current) setOpenCount((c) => c + 1);
    wasVisible.current = visible;
  }, [visible]);

  return (
    <Modal visible={visible} transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={onClose}>
      {visible ? (
        <SheetBody
          key={openCount}
          onClose={onClose}
          title={title}
          bottomPad={insets.bottom + spacing.lg}
          snapToContent={snapToContent}
        >
          {children}
        </SheetBody>
      ) : null}
    </Modal>
  );
}

type SheetBodyProps = {
  onClose: () => void;
  title?: string;
  bottomPad: number;
  snapToContent: boolean;
  children: React.ReactNode;
};

function SheetBody({ onClose, title, bottomPad, snapToContent, children }: SheetBodyProps) {
  const styles = useStyles();
  const translateYRef = useSharedValue(0);
  const overlayOpacityRef = useSharedValue(1);

  const pan = Gesture.Pan()
    .activeOffsetY([-12, 12])
    .failOffsetX([-15, 15])
    .onUpdate((e) => {
      if (e.translationY > 0) translateYRef.value = e.translationY;
      overlayOpacityRef.value = interpolate(
        Math.max(0, e.translationY),
        [0, DISMISS_DISTANCE],
        [1, 0],
        Extrapolation.CLAMP,
      );
    })
    .onEnd((e) => {
      if (e.translationY > DISMISS_DISTANCE || e.velocityY > DISMISS_VELOCITY) {
        translateYRef.value = withTiming(DISMISS_DISTANCE * 2, { duration: timing.fast });
        overlayOpacityRef.value = withTiming(0, { duration: timing.fast });
        runOnJS(onClose)();
      } else {
        translateYRef.value = withSpring(0, spring);
        overlayOpacityRef.value = withTiming(1, { duration: timing.fast });
      }
    });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateYRef.value }],
  }));
  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacityRef.value,
  }));

  return (
    // A Modal is its own window on Android, so gestures need their own root inside it.
    <GestureHandlerRootView style={styles.root}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <Animated.View entering={FadeIn.duration(timing.base)} style={[styles.overlay, overlayStyle]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={styles.overlayPressable}
            onPress={onClose}
          />
        </Animated.View>
        <Animated.View entering={SlideInDown.duration(timing.slow)} style={[styles.sheet, !snapToContent && styles.fixedHeight, sheetStyle]}>
          {/* Only the top drags, so the body stays free to scroll. */}
          <GestureDetector gesture={pan}>
            <View style={styles.grab}>
              <View style={styles.handle} />
              {title ? <Text style={styles.title}>{title}</Text> : null}
            </View>
          </GestureDetector>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[styles.body, { paddingBottom: bottomPad }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </GestureHandlerRootView>
  );
}

const useStyles = createStyles((colors) => ({
  root: {
    flex: 1,
  },
  fill: {
    flex: 1,
    justifyContent: "flex-end",
  },
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.overlay,
  },
  overlayPressable: {
    flex: 1,
  },
  sheet: {
    backgroundColor: colors.surfaceDialog,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    maxHeight: "88%",
    overflow: "hidden",
  },
  fixedHeight: {
    minHeight: "45%",
  },
  grab: {
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
  },
  title: {
    ...type.title,
    color: colors.foreground,
    marginTop: spacing.lg + spacing.xs,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  body: {
    paddingHorizontal: spacing.gutter,
  },
}));
