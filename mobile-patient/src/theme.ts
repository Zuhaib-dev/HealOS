// Hallmark · Patient workbench · modern minimal · evergreen
export const color = {
  paper: "#F4F8F6",
  surface: "#FFFFFF",
  ink: "#102F2A",
  muted: "#4A655F",
  line: "#D6E4DF",
  accent: "#076653",
  deep: "#084B40",
  focus: "#087662",
  field: "#819B92",
  placeholder: "#5D756E",
  mint: "#DDF4EA",
  pale: "#ECF6F0",
  light: "#CEEBE0",
  onDarkRule: "#428174",
  gold: "#FFE3A0",
  amber: "#FFF0CC",
  bronze: "#735014",
  danger: "#A12822",
  sun: "#F6CF78",
  grass: "#BBDBCC",
  foliage: "#70AF97",
  leaf: "#387862",
  metal: "#A47B34",
  glass: "#BCDCCF",
  cream: "#FFFEF5",
} as const;
export const layout = { gutter: 20, target: 48, radius: 18 } as const;

// Width is in logical points. Allow extra space for scaled labels and small screens.
export function patientLayout(width: number, fontScale: number) {
  const content = Math.min(width, 620) - layout.gutter * 2;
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
    compactTabs: (Math.min(width, 620) - 24) / 4 < 68 * fontScale,
  };
}
