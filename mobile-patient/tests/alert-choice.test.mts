import { test } from "node:test";
import assert from "node:assert/strict";
import { alertPlan, saveChoice, savedChoices } from "../src/alert-choice.ts";
const inactive = { available: true, enabled: false };
const enrolled = { available: true, enabled: true };
const undecided = { granted: false, canAskAgain: true };
const denied = { granted: false, canAskAgain: false };
const granted = { granted: true, canAskAgain: true };

test("first login offers care notifications only when available and askable", () => {
  assert.equal(alertPlan(inactive, undecided), "offer");
  assert.equal(
    alertPlan({ ...inactive, available: false }, undecided),
    "unavailable",
  );
  assert.equal(alertPlan(inactive, denied), "skip");
  assert.equal(alertPlan(inactive, granted), "offer");
  assert.equal(alertPlan(enrolled, granted), "enabled");
});
test("remembered choices never request OS permission automatically", () => {
  assert.equal(alertPlan(inactive, undecided, "off"), "skip");
  assert.equal(alertPlan(inactive, granted, "off"), "skip");
  assert.equal(alertPlan(inactive, granted, "on"), "restore");
  assert.equal(alertPlan(inactive, undecided, "on"), "skip");
  assert.equal(alertPlan(inactive, denied, "on"), "skip");
  assert.equal(alertPlan(enrolled, denied, "on"), "revoke");
});
test("account choices remain independent and corrupted data cannot grant consent", () => {
  const first = saveChoice(null, "patient A", "on");
  const both = saveChoice(first, "patient B", "off");
  assert.deepEqual(savedChoices(both), [
    ["patient B", "off"],
    ["patient A", "on"],
  ]);
  assert.deepEqual(savedChoices(saveChoice(both, "patient A", "off")), [
    ["patient A", "off"],
    ["patient B", "off"],
  ]);
  assert.deepEqual(savedChoices("invalid"), []);
  assert.deepEqual(
    savedChoices('[["patient A",true],["patient B","yes"]]'),
    [],
  );
});
