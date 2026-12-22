import React from "react";
import { View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing } from "@/theme/tokens";

type TicketQrProps = {
  orderId: string;
  size: number;
  padded?: boolean;
};

// Always drawn dark-on-white — scanners need the contrast regardless of the surrounding surface.
export function TicketQr({ orderId, size, padded = true }: TicketQrProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={[styles.frame, padded && styles.padded]}>
      <QRCode
        value={orderId}
        size={size}
        color={colors.paperForeground}
        backgroundColor={colors.paper}
      />
    </View>
  );
}

const useStyles = createStyles((colors) => ({
  frame: {
    alignSelf: "center",
    overflow: "hidden",
    borderRadius: radius.sm,
    backgroundColor: colors.paper,
  },
  padded: {
    borderRadius: radius.md,
    padding: spacing.md,
  },
}));
