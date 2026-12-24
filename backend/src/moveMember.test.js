// node --test src/moveMember.test.js
const test = require("node:test");
const assert = require("node:assert/strict");

const names = "tenant user job asset conversation generation marketingKit lookbook lookbookSlug lookbookEvent lookbookTemplate lifestyleModel notification creditAccount".split(" ");
const models = Object.fromEntries(names.map((name) => [name, require(`./models/${name}`)]));
const credit = require("./services/credits");
const { moveMember } = require("./services/moveMember");

/** Stubs every query, and returns the log of what would have been written. */
function world({ running = false, taken = false } = {}) {
  const log = [];
  for (const [name, Model] of Object.entries(models)) {
    Model.countDocuments = async () => 2;
    Model.distinct = async () => ["book"];
    Model.updateMany = async (filter, update) => log.push([name, update.tenantId]);
  }
  const member = {
    _id: "u", email: "a@b.com", tenantId: "old",
    applyGrants: ({ dataScope }) => log.push(["scope", dataScope.kind]),
    save: async () => log.push(["person", member.tenantId]),
  };
  models.user.findOne = async () => member;
  models.user.find = async () => [];
  models.user.exists = async () => taken;
  models.tenant.findOne = async () => ({ _id: "new", name: "New Org" });
  models.job.exists = async () => running;
  models.creditAccount.findOne = async () => ({ available: 40, reserved: 0, dailyAllowance: 100 });
  credit.setDailyAllowance = async ({ tenantId, amount }) => log.push(["allowance", tenantId, amount]);
  credit.transfer = async ({ tenantId, toUserId, amount }) => log.push(["returned", tenantId, toUserId, amount]);
  return log;
}
const run = (dryRun) => moveMember({ memberId: "u", organizationId: "new", dryRun });

test("a preview counts and writes nothing", async () => {
  const log = world();
  const summary = await run(true);
  assert.equal(summary.moves.chats, 2);
  assert.equal(summary.creditsReturned, 40);
  assert.deepEqual(log, []);
});

test("a move returns the credits, re-labels the work, then moves the person", async () => {
  const log = world();
  await run(false);
  assert.deepEqual(log.slice(0, 2), [["allowance", "old", null], ["returned", "old", null, 40]]);
  const moved = log.filter(([, to]) => to === "new").map(([name]) => name);
  for (const name of ["asset", "generation", "lookbook", "lookbookSlug", "notification"]) assert.ok(moved.includes(name), name);
  assert.deepEqual(log.slice(-3), [["scope", "own"], ["person", "new"], ["allowance", "new", 100]]);
});

test("refused, with nothing written, while something is running or the new org knows them", async () => {
  for (const blocked of [{ running: true }, { taken: true }]) {
    const log = world(blocked);
    await assert.rejects(run(false), /running|already has/);
    assert.deepEqual(log, []);
  }
});
