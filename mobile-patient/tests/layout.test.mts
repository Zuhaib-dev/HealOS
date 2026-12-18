import test from "node:test";
import assert from "node:assert/strict";
import {
  greeting,
  initials,
  color,
  layout,
  patientLayout,
} from "../src/theme.ts";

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

test("dashboard uses the local greeting and clinician initials", () => {
  assert.deepEqual([0, 11, 12, 16, 17, 23].map(greeting), [
    "Good morning",
    "Good morning",
    "Good afternoon",
    "Good afternoon",
    "Good evening",
    "Good evening",
  ]);
  assert.equal(initials("Dr.  Noor  Khan"), "NK");
  assert.equal(initials("Dr Patel"), "P");
  assert.equal(initials("  "), "");
  for (const width of [320, 375, 414, 768])
    for (const scale of [1, 1.3, 1.6, 2]) {
      const columns = patientLayout(width, scale).compactTabs ? 3 : 5;
      assert.ok(
        (Math.min(width, layout.contentMax) - 24 - 4 * (columns - 1)) /
          columns >=
          48,
      );
    }
});
test("calendar export uses UTC and excludes private visit fields", async () => {
  const { calendarEvent } = await import("../src/visit-display.ts");
  const source = {
    date: "2026-12-19",
    timeSlot: "00:15",
    slotEndTime: "00:30",
    doctorName: "Private name",
    id: "private identifier",
  };
  const event = calendarEvent(source);
  assert.match(event, /DTSTART:20261218T184500Z\r\nDTEND:20261218T190000Z/);
  assert.doesNotMatch(event, /Private name|private identifier/);
  assert.match(event, /SUMMARY:Appointment\r\nCLASS:PRIVATE/);
});
