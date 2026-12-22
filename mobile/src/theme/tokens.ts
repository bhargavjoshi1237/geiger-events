// Same in both themes: the pass a scanner reads, and anything drawn on top of a photo or video.
const fixedColors = {
  paper: "#ffffff",
  paperForeground: "#161616",
  paperMuted: "#525252",
  paperSecondary: "#6b6b6b",
  paperSubtle: "#f3f4f6",
  paperBorder: "#e5e7eb",
  paperDash: "#d4d4d4",
  media: "#1c1c1c",
  mediaRaised: "#2e2e2e",
  onMedia: "#ffffff",
  onMediaMuted: "rgba(255,255,255,0.8)",
  mediaControl: "rgba(255,255,255,0.94)",
  scrim: "rgba(0,0,0,0.55)",
  scrimStrong: "rgba(0,0,0,0.78)",
  scrimClear: "rgba(0,0,0,0)",
  onDestructive: "#ffffff",
  shadow: "rgba(0,0,0,0.14)",
} as const;

export const darkColors = {
  ...fixedColors,
  background: "#161616",
  foreground: "#e7e7e7",
  card: "#262626",
  muted: "#1f1f1f",
  mutedForeground: "#a3a3a3",
  accent: "#2a2a2a",
  primary: "#ffffff",
  primaryForeground: "#161616",
  destructive: "#7f1d1d",
  border: "#333333",
  borderMuted: "#3a3a3a",
  borderStrong: "#4a4a4a",
  surfaceSubtle: "#1f1f1f",
  surfaceCard: "#262626",
  surfaceActive: "#2a2a2a",
  surfaceHover: "#303030",
  surfaceDialog: "#242424",
  surfaceStrong: "#3a3a3a",
  textSecondary: "#999999",
  textTertiary: "#919191",
  success: "#34d399",
  danger: "#f87171",
  info: "#38bdf8",
  warning: "#fbbf24",
  overlay: "rgba(0,0,0,0.6)",
  // The canvas at zero, half and near-full alpha, so backdrops and bars fade into the page without a grey band.
  canvasClear: "rgba(22,22,22,0)",
  canvasHalf: "rgba(22,22,22,0.5)",
  canvasSolid: "rgba(22,22,22,0.96)",
  bar: "#2a2a2a",
} as const;

export type Colors = Record<keyof typeof darkColors, string>;

export const lightColors: Colors = {
  ...fixedColors,
  background: "#ffffff",
  foreground: "#111111",
  card: "#ffffff",
  muted: "#f5f5f5",
  mutedForeground: "#525252",
  accent: "#f0f0f0",
  primary: "#111111",
  primaryForeground: "#ffffff",
  destructive: "#d30005",
  border: "#e5e5e5",
  borderMuted: "#dcdcdc",
  borderStrong: "#cacacb",
  surfaceSubtle: "#f7f7f7",
  surfaceCard: "#f0f0f0",
  surfaceActive: "#ebebeb",
  surfaceHover: "#e5e5e5",
  surfaceDialog: "#ffffff",
  surfaceStrong: "#dcdcdc",
  textSecondary: "#6b6b6b",
  textTertiary: "#6e6e6e",
  success: "#047857",
  danger: "#d30005",
  info: "#0369a1",
  warning: "#a84f08",
  overlay: "rgba(0,0,0,0.45)",
  canvasClear: "rgba(255,255,255,0)",
  canvasHalf: "rgba(255,255,255,0.5)",
  canvasSolid: "rgba(255,255,255,0.96)",
  bar: "#ffffff",
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  // The left and right page margin; full-bleed blocks cancel it with -spacing.gutter.
  gutter: 20,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 28,
  pill: 999,
} as const;

export const fonts = {
  regular: "Geist_400Regular",
  medium: "Geist_500Medium",
  semibold: "Geist_600SemiBold",
  bold: "Geist_700Bold",
  mono: "GeistMono_500Medium",
  monoSemibold: "GeistMono_600SemiBold",
} as const;

type TypeToken = {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing?: number;
};

// Never set fontWeight: each Geist file IS one weight, so a weight on top of it
// makes RN/the browser synthesise a fake bold that measures narrower than it draws
// and clips the last glyph. Pick the face via fonts.* instead.
export const type = {
  hero: { fontFamily: fonts.medium, fontSize: 34, lineHeight: 39, letterSpacing: -0.8 },
  display: { fontFamily: fonts.medium, fontSize: 29, lineHeight: 34, letterSpacing: -0.6 },
  title: { fontFamily: fonts.medium, fontSize: 23, lineHeight: 29, letterSpacing: -0.35 },
  heading: { fontFamily: fonts.medium, fontSize: 18, lineHeight: 24, letterSpacing: -0.2 },
  subhead: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 },
  label: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
  labelStrong: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
  caption: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 16 },
  captionStrong: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  micro: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 15 },
  kicker: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  mono: { fontFamily: fonts.monoSemibold, fontSize: 13, lineHeight: 18, letterSpacing: 0.4 },
  monoSmall: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 16, letterSpacing: 0.3 },
  monoLarge: { fontFamily: fonts.monoSemibold, fontSize: 18, lineHeight: 22, letterSpacing: 0.6 },
  // Control's readouts: live counts and money read like an instrument, so they're set in mono.
  figure: { fontFamily: fonts.monoSemibold, fontSize: 30, lineHeight: 34, letterSpacing: -0.9 },
  figureSmall: { fontFamily: fonts.monoSemibold, fontSize: 18, lineHeight: 23, letterSpacing: -0.3 },
} satisfies Record<string, TypeToken>;

export const timing = {
  fast: 180,
  base: 240,
  slow: 320,
} as const;

export const spring = {
  damping: 18,
  stiffness: 220,
  mass: 0.9,
} as const;
