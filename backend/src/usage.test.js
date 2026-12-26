// node --test src/usage.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { summarise } = require("./services/usage");

test("pictures, coins and provider dollars add up per person and per model", () => {
  const id = (model, ruleId, day = "2026-12-01") => ({ userId: "u", tool: "cleaning", model, ruleId, day });
  const made = [{ _id: id("pro"), label: "Pro", runs: 2, inputs: 3, images: 4, videos: 0 }];
  const charged = [
    { _id: id("pro", "usd"), coins: 24, units: 2 },
    { _id: id("pro", "inr", "2026-12-02"), coins: 12, units: 1 },
    { _id: id("veo", "none"), coins: 50, units: 8 },
  ];
  const rules = new Map([
    ["usd", { providerRate: 0.1, providerCurrency: "USD" }],
    ["inr", { providerRate: 9.6, providerCurrency: "INR" }],
  ]);
  const [person] = summarise(made, charged, rules);

  assert.deepEqual([person.runs, person.inputs, person.images, person.coins, person.unpricedCoins], [2, 3, 4, 86, 50]);
  assert.ok(Math.abs(person.providerUsd - 0.3) < 0.001, String(person.providerUsd));
  assert.equal(person.breakdown.length, 2);
  assert.equal(person.breakdown.find((row) => row.model === "pro").label, "Pro");
  const byDay = person.days.map((entry) => [entry.label, entry.day, entry.images, entry.coins]).sort();
  assert.deepEqual(byDay, [["Pro", "2026-12-01", 4, 24], ["Pro", "2026-12-02", 0, 12], ["veo", "2026-12-01", 0, 50]]);
});
