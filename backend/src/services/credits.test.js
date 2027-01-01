// node --test src/services/credits.test.js
const test = require("node:test");
const assert = require("node:assert/strict");

const CreditAccount = require("../models/creditAccount");
const Tenant = require("../models/tenant");
const { toppedUp } = require("./credits");

const today = (timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());

/** Stubs the database, and counts the resets asked of it. */
function world(timezone) {
  const asked = { resets: 0 };
  Tenant.findById = () => ({ select: () => ({ lean: async () => ({ timezone }) }) });
  // Null is the database's answer when something else has just done today's.
  CreditAccount.findOneAndUpdate = async () => (asked.resets++, null);
  return asked;
}

test("a daily top-up is asked for once a day, in the organization's own day", async () => {
  // 25 hours apart, so never on the same date.
  for (const timezone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
    const asked = world(timezone);
    const done = { tenantId: "t", userId: "u", dailyAllowance: 100, lastResetOn: today(timezone) };
    assert.equal(await toppedUp(done), done);
    assert.equal(asked.resets, 0);
    await toppedUp({ ...done, lastResetOn: "2026-01-01" });
    assert.equal(asked.resets, 1);
  }
});

test("no account, or one with no daily allowance, is left alone", async () => {
  const asked = world("Asia/Kolkata");
  const plain = { dailyAllowance: null, available: 5 };
  assert.equal(await toppedUp(null), null);
  assert.equal(await toppedUp(plain), plain);
  assert.equal(asked.resets, 0);
});
