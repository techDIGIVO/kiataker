/**
 * Kiataker design tokens — light + dark palettes for the glass/gradient UI.
 * Colours are resolved at runtime through the theme context (useTheme), so the
 * app can switch Light / Dark / System. Radii, spacing, fonts and the brand
 * gradient are theme-independent.
 */

export interface Colors {
  bg: string;
  screen: string;
  card: string;
  card2: string;
  cardline: string;
  sheen: string;
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  tint: string;
  tintInk: string;
  nav: string;
  navline: string;
  warn: string;
  warnBg: string;
  danger: string;
  dangerBg: string;
  info: string;
  infoBg: string;
  /** brand constants (same in both themes) */
  primary: string;
  primaryDeep: string;
  mint: string;
  onGrad: string;
}

const BRAND = { primary: "#1A8A5C", primaryDeep: "#124C34", mint: "#22D98C", onGrad: "#FFFFFF" };

export const darkColors: Colors = {
  bg: "#060908",
  screen: "#070C0A",
  card: "rgba(255,255,255,0.06)",
  card2: "rgba(255,255,255,0.10)",
  cardline: "rgba(255,255,255,0.12)",
  sheen: "rgba(255,255,255,0.14)",
  ink: "#EDF6F0",
  ink2: "#9FB4A8",
  ink3: "#6E857A",
  line: "rgba(255,255,255,0.09)",
  tint: "rgba(34,217,140,0.16)",
  tintInk: "#59E6A8",
  nav: "rgba(14,22,18,0.62)",
  navline: "rgba(255,255,255,0.12)",
  warn: "#F2C766",
  warnBg: "rgba(240,185,60,0.17)",
  danger: "#FF9178",
  dangerBg: "rgba(255,110,90,0.16)",
  info: "#88BBF4",
  infoBg: "rgba(90,160,235,0.16)",
  ...BRAND,
};

export const lightColors: Colors = {
  bg: "#E7EDEA",
  screen: "#EDF2EF",
  card: "rgba(255,255,255,0.72)",
  card2: "rgba(255,255,255,0.88)",
  cardline: "rgba(255,255,255,0.9)",
  sheen: "rgba(255,255,255,0.9)",
  ink: "#0C1812",
  ink2: "#566760",
  ink3: "#879388",
  line: "rgba(12,24,18,0.07)",
  tint: "rgba(26,138,92,0.13)",
  tintInk: "#0E7A50",
  nav: "rgba(255,255,255,0.7)",
  navline: "rgba(255,255,255,0.9)",
  warn: "#8A5B00",
  warnBg: "#FBEFD5",
  danger: "#B23A28",
  dangerBg: "#FBE7E2",
  info: "#1E5FA5",
  infoBg: "#E4EFFB",
  ...BRAND,
};

/** Brand gradient stops for LinearGradient (deep green → mint). */
export const gradient = ["#124C34", "#1A8A5C", "#22D98C"] as const;

export const radius = {
  xs: 10,
  sm: 12,
  control: 14,
  field: 16,
  card: 22,
  lg: 26,
  pill: 999,
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  xxxl: 36,
} as const;

export const font = {
  heading: "Outfit_600SemiBold",
  headingBold: "Outfit_700Bold",
  body: "PlusJakartaSans_400Regular",
  bodyMedium: "PlusJakartaSans_500Medium",
  bodySemi: "PlusJakartaSans_600SemiBold",
} as const;

export type ToneName = "ok" | "warn" | "danger" | "info" | "muted";

/** Resolve a tone to fg/bg colours for the active palette. */
export function tones(c: Colors): Record<ToneName, { fg: string; bg: string }> {
  return {
    ok: { fg: c.tintInk, bg: c.tint },
    warn: { fg: c.warn, bg: c.warnBg },
    danger: { fg: c.danger, bg: c.dangerBg },
    info: { fg: c.info, bg: c.infoBg },
    muted: { fg: c.ink3, bg: c.card2 },
  };
}

/** Map a record/action status string to a semantic tone. */
export function statusTone(status: string): ToneName {
  const s = status.toUpperCase();
  if (["PAID", "SIGNED", "MANAGED", "ACTIVE", "RENEWED", "COMPLETED", "PASSED", "CONFIRMED"].includes(s)) return "ok";
  if (["OVERDUE", "FAILED", "FLAGGED", "FORFEIT", "ESCALATED"].includes(s)) return "danger";
  if (["DUE", "PENDING", "AWAITING", "IN_REVIEW", "WAITING_ON_OTHER_PARTY", "NOTICE_TO_QUIT", "URGENT"].includes(s)) return "warn";
  if (["DISPUTED", "TENANT_DISPUTED", "SERVED", "SENT", "IN_PROGRESS", "ACKNOWLEDGED"].includes(s)) return "info";
  return "muted";
}
