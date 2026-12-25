import {
  BadgeDollarSign,
  Banknote,
  LayoutTemplate,
  Percent,
  Settings,
  Users,
} from "lucide-react";

import { defineAddon } from "../manifest_schema";

export default defineAddon({
  id: "affiliates",
  name: "Affiliates",
  description:
    "Give people a link or code for your events, pay them commission on the tickets it sells, and keep track of what you owe.",
  version: "1.0.0",
  category: "Revenue",
  icon: BadgeDollarSign,
  accent: "emerald",
  features: [
    "A page for every affiliate with their links, visits, sales and payouts, opened from an email",
    "One program per event with its own rates, tiers, limits and rules",
    "Tiers you set by hand, or that follow recent sales",
    "Sales credited by link or discount code, recorded on the server",
    "Commission per currency that you approve, that refunds take back, and that you record as paid",
  ],
  nav: {
    title: "Affiliates",
    icon: BadgeDollarSign,
    insertAfter: "Orders",
  },
  screens: [
    {
      key: "roster",
      title: "Affiliates",
      icon: Users,
      load: () => import("./screens/affiliates_roster"),
    },
    {
      key: "programs",
      title: "Programs",
      icon: BadgeDollarSign,
      load: () => import("./screens/programs"),
    },
    {
      key: "commissions",
      title: "Commissions",
      icon: Percent,
      load: () => import("./screens/commissions"),
    },
    {
      key: "payouts",
      title: "Affiliate Payouts",
      icon: Banknote,
      load: () => import("./screens/affiliate_payouts"),
    },
    {
      key: "templates",
      title: "Program Templates",
      icon: LayoutTemplate,
      load: () => import("./screens/program_templates"),
    },
    {
      key: "settings",
      title: "Affiliate Settings",
      icon: Settings,
      load: () => import("./screens/affiliate_settings"),
    },
  ],
  permissions: [
    {
      key: "view.affiliates",
      label: "Affiliates",
      group: "Workspace views",
    },
    {
      key: "affiliates.manage",
      label: "Manage affiliate programs and payouts",
      group: "Administration",
    },
  ],
  defaultConfig: {
    attributionWindowDays: 30,
    commissionBase: "tickets",
    discountHandling: "post",
  },
});
