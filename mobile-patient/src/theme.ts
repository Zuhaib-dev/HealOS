// Hallmark · modern minimal · calm clinical dashboard · evergreen accents
export const color = {
  ochre: "#B9793D",
  paper: "#F5F7F6",
  surface: "#FFFFFF",
  ink: "#18302F",
  muted: "#526864",
  line: "#E1EAE6",
  accent: "#176B62",
  deep: "#10564E",
  focus: "#08684E",
  field: "#A5B8B2",
  placeholder: "#5C7066",
  mint: "#E0F1EA",
  pale: "#EDF4F0",
  light: "#D6EEE1",
  onDarkRule: "#4A7669",
  gold: "#FFE2A2",
  amber: "#FFF0D6",
  bronze: "#6D4615",
  danger: "#A12925",
  dangerWash: "#FBEAE7",
  inverse: "#F4FFF8",
  sky: "#E1EEFA",
  navy: "#235788",
  lavender: "#F0EBFC",
  violet: "#5A4690",
  scrim: "#09261F",
} as const;

export const layout = {
  gutter: 20,
  target: 48,
  radius: 16,
  panelRadius: 18,
  contentMax: 640,
} as const;
export const motion = { enter: 145, shift: 5 } as const;
export const typography = {
  title: {
    fontSize: 28,
    fontFamily: "DMSans_700Bold",
    letterSpacing: -1.25,
    color: color.ink,
  },
  section: {
    fontSize: 20,
    fontFamily: "DMSans_700Bold",
    letterSpacing: -0.45,
    color: color.ink,
  },
  label: { fontSize: 15, fontFamily: "DMSans_600SemiBold", color: color.ink },
  body: {
    fontFamily: "DMSans_400Regular",
    fontSize: 16,
    lineHeight: 24,
    color: color.ink,
  },
  caption: {
    fontFamily: "DMSans_400Regular",
    fontSize: 14,
    lineHeight: 21,
    color: color.muted,
  },
  eyebrow: {
    fontSize: 11,
    fontFamily: "DMSans_700Bold",
    letterSpacing: 1.35,
    color: color.accent,
  },
  amount: {
    fontSize: 26,
    fontFamily: "DMSans_700Bold",
    fontVariant: ["tabular-nums"],
    letterSpacing: -0.6,
    color: color.ink,
  },
} as const;

export function initials(name: string) {
  return name
    .trim()
    .replace(/^dr\.?\s+/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? "")
    .join("")
    .toUpperCase();
}
export function greeting(hour: number) {
  return hour < 12
    ? "Good morning"
    : hour < 17
      ? "Good afternoon"
      : "Good evening";
}
// Logical widths account for platform font scaling before squeezing labels.
export function patientLayout(width: number, fontScale: number) {
  const content = Math.max(
    layout.target,
    Math.min(width, layout.contentMax) - layout.gutter * 2,
  );
  const dayWidth = Math.max(layout.target, Math.ceil(34 * fontScale + 14));
  const dayColumns =
    ([7, 4, 3, 2, 1] as const).find(
      (count) => count * dayWidth + (count - 1) * 6 <= content,
    ) ?? 1;
  return {
    dayColumns,
    daySize: Math.floor((content - (dayColumns - 1) * 6) / dayColumns),
    stackActions: content < 320 * fontScale,
    stackFilters: content < 272 * fontScale,
    compactTabs: (Math.min(width, layout.contentMax) - 24) / 5 < 56 * fontScale,
  };
}
