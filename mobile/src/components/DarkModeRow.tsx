import React from "react";

import { ListRow } from "@/components/ui/ListRow";
import { Switch } from "@/components/ui/Switch";
import { useTheme } from "@/theme/theme";

// The app's theme setting, shared by More in both modes. Light is the default.
export function DarkModeRow({ divider = true }: { divider?: boolean }) {
  const { scheme, setScheme } = useTheme();
  return (
    <ListRow
      title="Dark mode"
      subtitle="Use the dark theme across the app"
      trailing={<Switch value={scheme === "dark"} onValueChange={(on) => setScheme(on ? "dark" : "light")} label="Dark mode" />}
      divider={divider}
    />
  );
}
