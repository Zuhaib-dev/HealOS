import test from "node:test";
import assert from "node:assert/strict";
import { color, layout, patientLayout } from "../src/theme.ts";

test("booking dates retain a full touch target and avoid a six-plus-one week", () => {
  for (const width of [320, 360, 375, 390, 414, 768]) {
    for (const scale of [1, 1.3, 1.6, 2]) {
      const { dayColumns, daySize } = patientLayout(width, scale);
      assert.ok(daySize >= layout.target);
      assert.ok(
        daySize * dayColumns + 6 * (dayColumns - 1) <=
          Math.min(width, layout.contentMax) - layout.gutter * 2,
      );
      assert.ok(dayColumns <= 4 || dayColumns === 7);
    }
  }
  assert.equal(patientLayout(375, 1).dayColumns, 4);
  assert.equal(patientLayout(414, 1).dayColumns, 7);
});
test("shortcuts and navigation reflow with scaled text", () => {
  assert.equal(patientLayout(320, 1).stackActions, true);
  assert.equal(patientLayout(375, 1).stackActions, false);
  const large = patientLayout(375, 1.6);
  assert.ok(large.stackActions && large.stackFilters && large.compactTabs);
});
function luminance(hex: string) {
  return [0.2126, 0.7152, 0.0722].reduce((sum, w, i) => {
    const c = parseInt(hex.slice(i * 2 + 1, i * 2 + 3), 16) / 255;
    return sum + w * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);
}
test("patient text and status colors retain readable contrast", () => {
  for (const [fg, bg] of [
    [color.ink, color.paper],
    [color.muted, color.paper],
    [color.surface, color.accent],
    [color.gold, color.deep],
    [color.light, color.deep],
    [color.accent, color.mint],
    [color.bronze, color.amber],
    [color.danger, color.paper],
    [color.danger, color.dangerWash],
    [color.inverse, color.deep],
    [color.muted, color.surface],
    [color.placeholder, color.surface],
  ] as const) {
    const a = luminance(fg),
      b = luminance(bg);
    assert.ok(
      (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5,
      fg + " on " + bg,
    );
  }
});
