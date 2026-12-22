import React, { useState } from "react";
import { TextInput, View } from "react-native";
import type { TextInputProps } from "react-native";

import { Icon, type IconName } from "@/components/ui/icons";
import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";

type InputProps = TextInputProps & {
  leftIcon?: IconName;
};

export function Input({ leftIcon, ...props }: InputProps) {
  const styles = useStyles();
  const colors = useColors();
  const [focused, setFocused] = useState(false);

  return (
    <View style={[styles.frame, focused && styles.frameFocused]}>
      {leftIcon ? (
        // Padding has to sit on a View: it is a no-op on a fixed-size svg glyph.
        <View style={styles.icon}>
          <Icon name={leftIcon} size={18} color={colors.textSecondary} />
        </View>
      ) : null}
      <TextInput
        {...props}
        placeholderTextColor={colors.textTertiary}
        selectionColor={colors.foreground}
        style={[styles.input, leftIcon && styles.inputWithIcon, props.style]}
        onFocus={(e) => {
          setFocused(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          props.onBlur?.(e);
        }}
      />
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  frame: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
  },
  frameFocused: {
    borderColor: colors.foreground,
  },
  icon: {
    paddingLeft: spacing.lg,
  },
  input: {
    flex: 1,
    minHeight: 52,
    paddingHorizontal: spacing.lg,
    ...type.body,
    color: colors.foreground,
  },
  inputWithIcon: {
    paddingLeft: spacing.sm + 2,
  },
}));
