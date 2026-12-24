"use client";

import React from "react";

import { RecordsScreen } from "@/components/internal/shared/records/records_kit";
import { advertisingApi } from "@/lib/supabase/advertising";
import { MODULES } from "./modules";

// Record screens of the Advertising area. Connections and Insights have their own files.

const screen = (key) => {
  const mod = MODULES[key];
  function ModuleScreen() {
    return <RecordsScreen mod={mod} api={advertisingApi} />;
  }
  ModuleScreen.displayName = `${mod.singular.replace(/\s+/g, "")}Screen`;
  return ModuleScreen;
};

export const AdCampaignsScreen = screen("campaign");
export const BudgetsScreen = screen("budget");
