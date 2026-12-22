import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { selectionFeedback } from "@/lib/haptics";
import { createStyles } from "@/theme/theme";
import { spring, type } from "@/theme/tokens";

type SegmentOption = { value: string; label: string };

type SegmentedProps = {
  options: SegmentOption[];
  value: string;
  onChange: (value: string) => void;
};

// Text tabs over a hairline: the current one is dark with a rule under it that slides to the next.
export function Segmented({ options, value, onChange }: SegmentedProps) {
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const active = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const segmentWidth = options.length ? width / options.length : 0;
  // Holds the tab's index, not its pixels, so the rule is already in place on the first layout.
  const index = useSharedValue(active);

  useEffect(() => {
    index.value = withSpring(active, { ...spring, overshootClamping: true });
  }, [active, index]);

  const ruleStyle = useAnimatedStyle(() => ({
    width: segmentWidth,
    transform: [{ translateX: index.value * segmentWidth }],
  }));

  return (
    <View style={styles.track} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {options.map((o) => {
        const focused = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={o.label}
            onPress={() => {
              selectionFeedback();
              if (!focused) onChange(o.value);
            }}
            style={styles.segment}
          >
            <Text style={[styles.label, focused && styles.labelFocused]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
      <Animated.View pointerEvents="none" style={[styles.rule, ruleStyle]} />
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  track: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderStrong,
  },
  rule: {
    position: "absolute",
    left: 0,
    bottom: 0,
    height: 2,
    backgroundColor: colors.foreground,
  },
  segment: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    height: 46,
    paddingHorizontal: 4,
  },
  label: {
    ...type.label,
    fontSize: 15,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  labelFocused: {
    color: colors.foreground,
  },
}));
