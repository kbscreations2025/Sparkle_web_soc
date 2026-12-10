require("dotenv").config();
const mongoose = require("mongoose");
const config = require("../config");
const CreditAccount = require("../models/creditAccount");
const CreditLedger = require("../models/creditLedger");
const Job = require("../models/job");
const User = require("../models/user");

/**
 * Sets every account's `reserved` back to what its runs in flight actually
 * hold. For after holds were left open or released twice (Oct–Dec 2026: see
 * creditReaper.js and closedAlready in services/credits.js).
 *
 *   - Frozen (reserved above that): the extra is unfrozen. `available` goes
 *     up, `balance` stays — nothing was ever charged for it.
 *   - Released twice (reserved below it, often negative): cleared without
 *     taking anything back. `available` stays what the person sees, and
 *     `balance` is raised to match, recorded as an `adjust` in the ledger.
 *
 *   node src/scripts/reconcileReserved.js          # dry run: what would change
 *   node src/scripts/reconcileReserved.js --apply  # write it
 *
 * A run still queued or running after STALE_AFTER_MS will never finish (its
 * Redis job is gone); with --apply it is marked failed and stops counting.
 * An account is written only if it hasn't moved since it was read, and one
 * that took a hold in the last two minutes is left for the next run — its
 * job may not exist yet. Run it again until it reports nothing to fix.
 */

const STALE_AFTER_MS = 2 * 60 * 60 * 1000;
const RECENT_HOLD_MS = 2 * 60 * 1000;

async function closeStaleJobs(staleBefore, apply) {
  const stale = await Job.find({ status: { $in: ["queued", "running"] }, createdAt: { $lt: staleBefore } });
  for (const job of stale) {
    console.log(`stale ${job.status} run ${job._id} (${job.tool}, ${job.createdAt.toISOString()}), held ${job.credits?.held ?? 0}`);
    if (!apply) continue;

    // Closed without a refund: its hold is part of the account's `reserved`,
    // which the reconcile below resets.
    job.credits.settled = true;
    job.status = "failed";
    job.error = { message: "This run never finished. Nothing was charged for it.", code: "stale" };
    job.finishedAt = new Date();
    await job.save();
  }
  return stale.length;
}

/** What this account's runs still in flight hold. */
async function liveHeldFor(accountId, staleBefore) {
  const [row] = await Job.aggregate([
    {
      $match: {
        "credits.accountId": accountId,
        status: { $in: ["queued", "running"] },
        createdAt: { $gte: staleBefore },
        "credits.held": { $gt: 0 },
        "credits.settled": false,
      },
    },
    { $group: { _id: null, held: { $sum: "$credits.held" } } },
  ]);
  return row?.held ?? 0;
}

async function main() {
  const apply = process.argv.includes("--apply");
  // Not connectDb(): its syncIndexes writes, and a dry run must write nothing.
  await mongoose.connect(config.mongoUri, { dbName: config.mongoDbName, serverSelectionTimeoutMS: 10000, autoIndex: false });

  const staleBefore = new Date(Date.now() - STALE_AFTER_MS);
  const staleCount = await closeStaleJobs(staleBefore, apply);

  let fixed = 0;
  let busy = 0;
  let unfrozen = 0;
  let kept = 0;

  for (const { _id } of await CreditAccount.find({}).select("_id").lean()) {
    // Read the account, then its runs: a hold taken in between moves the
    // account, and the guarded write below then refuses.
    const account = await CreditAccount.findById(_id).lean();
    const target = await liveHeldFor(_id, staleBefore);
    if (account.reserved === target && account.available === account.balance - target) continue;

    const frozen = account.reserved >= target;
    const balance = frozen ? account.balance : account.available + target;
    const available = balance - target;

    const user = account.userId ? await User.findById(account.userId).select("name").lean() : null;
    const holder = user?.name ?? (account.userId ? String(account.userId) : "organization pool");
    console.log(
      `${holder}: reserved ${account.reserved} → ${target}, ` +
        (frozen
          ? `available ${account.available} → ${available}`
          : `balance ${account.balance} → ${balance} (available stays ${available})`)
    );

    if (await CreditLedger.exists({ accountId: _id, kind: "hold", createdAt: { $gt: new Date(Date.now() - RECENT_HOLD_MS) } })) {
      busy += 1;
      console.log("   took a hold just now — left for the next run");
      continue;
    }
    if (!apply) {
      fixed += 1;
      if (frozen) unfrozen += available - account.available;
      else kept += balance - account.balance;
      continue;
    }

    const updated = await CreditAccount.findOneAndUpdate(
      { _id, balance: account.balance, reserved: account.reserved, available: account.available },
      { $set: { reserved: target, balance, available } },
      { returnDocument: "after" }
    );
    if (!updated) {
      busy += 1;
      console.log("   moved while this ran — left for the next run");
      continue;
    }
    fixed += 1;
    if (frozen) unfrozen += available - account.available;
    else kept += balance - account.balance;

    await CreditLedger.create({
      tenantId: account.tenantId,
      accountId: _id,
      userId: account.userId,
      kind: "adjust",
      amount: balance - account.balance,
      held: account.reserved - target,
      balanceAfter: balance,
      actorName: "reconcileReserved",
      reason: frozen
        ? `unfroze ${account.reserved - target} credits: holds never released`
        : `cleared reserved ${account.reserved} without taking credits back: holds released twice`,
      idempotencyKey: `adjust:reserved:${_id}:${Date.now()}`,
    });
  }

  console.log(
    `\n${apply ? "Applied" : "Dry run"}: ${staleCount} stale run(s), ${fixed} account(s) fixed — ` +
      `${unfrozen} credits unfrozen, ${kept} double-released credits left with their holders` +
      `${busy ? `; ${busy} busy, run it again` : ""}.`
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
