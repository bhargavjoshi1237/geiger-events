import React from "react";
import { ActivityIndicator, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { useTicketCode } from "@/lib/live_codes";
import { createStyles, useColors } from "@/theme/theme";
import { radius, spacing } from "@/theme/tokens";

type TicketQrProps = {
  orderId: string;
  live?: boolean;
  size: number;
  padded?: boolean;
};

// Always drawn dark-on-white — scanners need the contrast regardless of the surrounding surface.
export function TicketQr({ orderId, live = false, size, padded = true }: TicketQrProps) {
  const styles = useStyles();
  const colors = useColors();
  const code = useTicketCode(orderId, live);
  return (
    <View style={[styles.frame, padded && styles.padded]}>
      {code ? (
        <QRCode
          value={code}
          size={size}
          color={colors.paperForeground}
          backgroundColor={colors.paper}
        />
      ) : (
        <View style={[styles.waiting, { width: size, height: size }]}>
          <ActivityIndicator color={colors.paperMuted} />
        </View>
      )}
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
  waiting: {
    alignItems: "center",
    justifyContent: "center",
  },
  padded: {
    borderRadius: radius.md,
    padding: spacing.md,
  },
}));
