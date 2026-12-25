import assert from "node:assert/strict";
import { test } from "node:test";
import { settingsSchema } from "../../src/lib/validation/settings.ts";
import { checkItemSchema } from "../../src/lib/validation/societies.ts";

const ok = {
  businessName: "Tap & Toggle", supportPhone: "", supportEmail: "", businessUpiId: "", workingDays: [1, 2], workStart: "09:00", workEnd: "19:00", slotMinutes: 60, maxBookingsPerSlot: 5,
  bookingHorizonDays: 14, travelBufferMinutes: 30, slotLeadMinutes: 30, emergencyEnabled: true, unclaimedAlertMinutes: 15, defaultRadiusKm: 10, maxRadiusKm: 25,
  lateAlertMinutes: 30, overrunAlertMinutes: 120, paymentAlertMinutes: 60, unsettledAlertHours: 24,
};

test("alert limits stay inside what the database accepts", () => {
  assert.equal(settingsSchema.safeParse(ok).success, true);
  for (const [k, low, high] of [["lateAlertMinutes", 4, 1441], ["overrunAlertMinutes", 14, 2881], ["paymentAlertMinutes", 4, 2881], ["unsettledAlertHours", 0, 337]] as const) {
    assert.equal(settingsSchema.safeParse({ ...ok, [k]: low }).success, false, `${k} too small`);
    assert.equal(settingsSchema.safeParse({ ...ok, [k]: high }).success, false, `${k} too big`);
    assert.equal(settingsSchema.safeParse({ ...ok, [k]: undefined }).success, false, `${k} missing`);
  }
});

test("a check is about safety only when somebody says so", () => {
  const item = { key: null, label: "Police check", required: true, active: true, order: 10 };
  assert.equal(checkItemSchema.parse(item).critical, false);
  assert.equal(checkItemSchema.parse({ ...item, critical: true }).critical, true);
});
