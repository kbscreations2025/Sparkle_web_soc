const CreditAccount = require("../models/creditAccount");
const CreditLedger = require("../models/creditLedger");
const CreditPricingRule = require("../models/creditPricingRule");
const Tenant = require("../models/tenant");

/**
 * The credit system: what a run costs, freezing it while the run happens,
 * and charging for what was actually delivered.
 *
 * ── the shape of a charge ───────────────────────────────────────────────
 * A run is quoted when it is queued and charged when it finishes, and the
 * two numbers are allowed to differ. Four images are quoted; if two come
 * back, two are charged and the rest is returned. Nothing is charged for a
 * run that fails.
 *
 * Between those points the credits are *frozen*: taken out of what the user
 * can spend, but not yet spent. That is what stops ten simultaneous jobs
 * from each passing an affordability check that only the first can really
 * afford.
 *
 * ── what is billed ──────────────────────────────────────────────────────
 * The primary model only. A job that also makes a helper call — Image to
 * Video reads the piece with a text model before filming it, Marketing Kit
 * writes copy alongside its shots — is billed for the video or the images,
 * and the helper is absorbed. At current rates that helper is 3 credits
 * against 800 for a clip, and pricing it separately would cost an exact
 * quote on the button for a rounding error on the invoice.
 */

/**
 * Credit totals per organization, in one aggregate rather than a query per
 * row. Sums every account under a tenant — the pool and each member — and
 * keeps the pool separately, since granting to an organization and granting
 * to its people are different acts.
 *
 * `tenantIds` narrows it. Without that the single-organization pages were
 * grouping the whole collection and discarding all but one row.
 */
async function totalsByTenant(tenantIds = null) {
  const rows = await CreditAccount.aggregate([
    ...(tenantIds ? [{ $match: { tenantId: { $in: [].concat(tenantIds) } } }] : []),
    {
      $group: {
        _id: "$tenantId",
        balance: { $sum: "$balance" },
        reserved: { $sum: "$reserved" },
        available: { $sum: "$available" },
        pool: { $sum: { $cond: [{ $eq: ["$userId", null] }, "$balance", 0] } },
        // What the organization's own Credits page calls "Available" — the
        // pool less anything frozen — so the console shows the same number.
        poolAvailable: { $sum: { $cond: [{ $eq: ["$userId", null] }, "$available", 0] } },
      },
    },
  ]);
  return new Map(rows.map((row) => [String(row._id), row]));
}

/**
 * What each organization has been given, net: every super-admin grant (to
 * its pool or a member) less every revoke. Transfers inside the organization
 * and daily top-ups only move credits it already had, so they don't count.
 * Read beside `totalsByTenant`'s balance, it answers "how much of what we
 * gave is left".
 */
async function givenByTenant(tenantIds = null) {
  const rows = await CreditLedger.aggregate([
    {
      $match: {
        kind: { $in: ["grant", "revoke"] },
        ...(tenantIds ? { tenantId: { $in: [].concat(tenantIds) } } : {}),
      },
    },
    { $group: { _id: "$tenantId", given: { $sum: "$amount" } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.given]));
}

/**
 * Per-member balances for one organization, keyed by user id.
 *
 * Here rather than in a route because three routes need it and two of them
 * had copied it — and all three feed the same `Member` shape to the same
 * table, so a field added to one copy and not the other shows up as
 * `undefined` for one caller only.
 */
async function balancesByUser(tenantId) {
  const accounts = await CreditAccount.find({ tenantId, userId: { $ne: null } })
    .select("userId balance reserved available dailyAllowance")
    .lean();

  return new Map(
    accounts.map((account) => [
      String(account.userId),
      {
        balance: account.balance,
        reserved: account.reserved,
        available: account.available,
        dailyAllowance: account.dailyAllowance ?? null,
      },
    ])
  );
}

/** Errors the caller is expected to handle rather than log. */
class InsufficientCreditsError extends Error {
  constructor(required, available) {
    super("You do not have enough credits for this run.");
    this.name = "InsufficientCreditsError";
    this.code = "insufficient_credits";
    this.required = required;
    this.available = available;
  }
}

/**
 * How many priced units a request is worth.
 *
 * `per_image` counts the pictures asked for, `per_second` the length of the
 * clip, and `per_request` is always one. A unit that cannot be read from the
 * request falls back to 1 rather than 0: an unpriced run is a revenue leak,
 * and a wrong-but-visible charge is easier to notice and fix than a free one.
 */
function unitsFor(unit, { count, durationSeconds } = {}) {
  if (unit === "per_second") return Math.max(1, Math.round(durationSeconds || 1));
  if (unit === "per_image") return Math.max(1, Math.round(count || 1));
  return 1;
}

/**
 * What one run will cost, and under which rule.
 *
 * `modelId` must be the real model id. Image to Video's `request.model` is a
 * composite — "veo-3.1-generate-preview:720p:8s:3views" — built for the
 * duration estimator, and it matches no pricing rule; that route keeps the
 * clean id in `request.modelId`. Callers pass `request.modelId ?? request.model`,
 * and getting this wrong bills every video at the catch-all rate.
 */
async function quote({ tenantId, tool, modelId, quality, count, durationSeconds }) {
  const rules = await CreditPricingRule.findApplicable({ tenantId, tool, modelId, quality });
  // The seeded catch-all (modelId: null) means this is effectively never
  // empty — but a database seeded differently is not this code's business to
  // assume, and a run with no price must not be a free run.
  const rule = rules[0] || null;
  if (!rule) return null;

  const units = unitsFor(rule.unit, { count, durationSeconds });
  const unitPrice = Math.max(0, Math.round(rule.creditsPerUnit));

  return {
    ruleId: rule._id,
    ruleLabel: rule.label,
    unit: rule.unit,
    unitPrice,
    units,
    cost: unitPrice * units,
    modelId: modelId || null,
    quality: quality || null,
  };
}

/**
 * Writes a ledger entry, or reports that this exact entry already exists.
 *
 * Every balance change goes through here first, and only moves the account
 * if the insert was genuinely new. That ordering is what makes a repeated
 * settlement a no-op instead of a second charge.
 */
async function record(entry) {
  try {
    return { entry: await CreditLedger.create(entry), duplicate: false };
  } catch (err) {
    // 11000 is Mongo's duplicate-key error: this exact movement is already
    // recorded, so the balance was already moved for it.
    if (err.code === 11000) return { entry: null, duplicate: true };
    throw err;
  }
}

/**
 * Whether a hold was already closed, settled or refunded. A hold closes once:
 * its settle and its refund have different keys, so the unique index alone
 * let a refund and a settle both release it — 77 runs, Oct–Dec 2026.
 *
 * shortcut: check-then-insert, so a settle and a refund in the same instant
 * could still both pass; give both one shared key if that is ever seen.
 */
async function closedAlready(key) {
  return Boolean(await CreditLedger.exists({ idempotencyKey: { $in: [`settle:${key}`, `refund:${key}`] } }));
}

/**
 * Freezes the cost of a run before it is queued.
 *
 * @throws {InsufficientCreditsError} when the account cannot cover it — the
 *         route turns this into a 402 and never queues the job.
 * @returns what was frozen, to be stored on the job and closed out later.
 */
async function holdForRun({ tenantId, userId, userName, tool, priced, jobHint }) {
  // A member on a daily allowance gets today's top-up before the first run
  // of the day is priced, even if the scheduled pass hasn't reached them yet.
  const account = await toppedUp(await CreditAccount.ensure(tenantId, userId));
  if (priced.cost <= 0) return { accountId: account._id, ...priced, held: 0 };

  const updated = await CreditAccount.hold(account._id, priced.cost);
  if (!updated) throw new InsufficientCreditsError(priced.cost, account.available);

  // The account has already moved. A hold with no ledger entry and no job is
  // one nothing could ever find to release, so a failed write gives it back.
  await record({
    tenantId,
    accountId: account._id,
    userId,
    kind: "hold",
    amount: 0,
    held: priced.cost,
    balanceAfter: updated.balance,
    tool,
    pricingRuleId: priced.ruleId,
    modelId: priced.modelId,
    quality: priced.quality,
    unit: priced.unit,
    unitPrice: priced.unitPrice,
    units: priced.units,
    actorUserId: userId,
    actorName: userName,
    // Nothing has a job id yet — the hold has to succeed before the job is
    // created, or a job could start that was never paid for. The key is
    // made unique by the account and the clock, and rewritten with the real
    // job id by `attachJob` once the queue has accepted it.
    idempotencyKey: `hold:${account._id}:${jobHint}`,
  }).catch(async (err) => {
    await CreditAccount.release(account._id, priced.cost);
    throw err;
  });

  return { accountId: account._id, ...priced, held: priced.cost };
}

/** Links a hold to the job it paid for, once the queue has accepted it. */
async function attachJob(jobHint, accountId, jobId) {
  await CreditLedger.updateOne({ idempotencyKey: `hold:${accountId}:${jobHint}` }, { $set: { jobId } });
}

/**
 * Charges a finished run for what it actually delivered.
 *
 * `deliveredUnits` is the real count — `deliveredCount` from the batch
 * runner, which is already the number of pictures that came back rather
 * than the number asked for. Anything frozen beyond it is returned.
 */
async function settleRun({ credits, jobId, generationId, deliveredUnits }) {
  if (!credits?.held) return null;
  if (await closedAlready(jobId || credits.jobHint)) return null;

  const actual = Math.min(credits.held, Math.max(0, Math.round(deliveredUnits ?? credits.units)) * credits.unitPrice);

  const { duplicate } = await record({
    tenantId: credits.tenantId,
    accountId: credits.accountId,
    userId: credits.userId,
    kind: "settle",
    amount: -actual,
    held: credits.held,
    tool: credits.tool,
    jobId,
    generationId: generationId || null,
    pricingRuleId: credits.ruleId,
    modelId: credits.modelId,
    quality: credits.quality,
    unit: credits.unit,
    unitPrice: credits.unitPrice,
    units: Math.round(actual / (credits.unitPrice || 1)),
    // A synchronous route has no job to key on — Chat to Edit answers in the
    // request rather than through the queue — so it falls back to the hint
    // the hold was taken under, which is unique per hold. Without this every
    // such run would key on "settle:null" and the second one would be
    // silently dropped as a duplicate.
    idempotencyKey: `settle:${jobId || credits.jobHint}`,
  });
  // Already settled — a re-delivered job, not a second charge.
  if (duplicate) return null;

  return CreditAccount.settle(credits.accountId, credits.held, actual);
}

/**
 * Returns a hold in full: the run failed for good, or was cancelled.
 *
 * Deliberately NOT called between attempts. A job that will be retried keeps
 * its hold — releasing and re-taking it would let a user at their limit be
 * locked out by their own retry.
 */
async function refundRun({ credits, jobId, reason }) {
  if (!credits?.held) return null;
  if (await closedAlready(jobId || credits.jobHint)) return null;

  const { duplicate } = await record({
    tenantId: credits.tenantId,
    accountId: credits.accountId,
    userId: credits.userId,
    kind: "refund",
    amount: 0,
    held: credits.held,
    tool: credits.tool,
    jobId,
    pricingRuleId: credits.ruleId,
    modelId: credits.modelId,
    reason: reason || null,
    // A hold released before the job was ever created has no job id to key
    // on — the queue refusing the work is exactly that case — so it falls
    // back to the hint the hold was taken under, which is unique per hold.
    idempotencyKey: `refund:${jobId || credits.jobHint}`,
  });
  if (duplicate) return null;

  return CreditAccount.release(credits.accountId, credits.held);
}

/**
 * The tail of an idempotency key for a movement a person makes on purpose —
 * a grant, a revoke, a transfer — which is never retried, so every call is
 * its own entry.
 */
function uniqueStamp() {
  return `${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
}

/** A super admin putting credits into an organization pool or a person's account. */
async function grant({ tenantId, userId = null, amount, actorUserId, actorName, reason }) {
  const account = await CreditAccount.ensure(tenantId, userId);
  const updated = await CreditAccount.credit(account._id, amount);

  await record({
    tenantId,
    accountId: account._id,
    userId,
    kind: "grant",
    amount,
    balanceAfter: updated.balance,
    actorUserId,
    actorName,
    reason: reason || null,
    idempotencyKey: `grant:${account._id}:${uniqueStamp()}`,
  });

  return updated;
}

/**
 * Taking credits back.
 *
 * Capped at what is spendable, so credits frozen by a job already running
 * cannot be pulled out from under it — that job still has to settle.
 */
async function revoke({ tenantId, userId = null, amount, actorUserId, actorName, reason }) {
  const account = await CreditAccount.ensure(tenantId, userId);
  const updated = await CreditAccount.debit(account._id, amount);
  if (!updated) throw new InsufficientCreditsError(amount, account.available);

  await record({
    tenantId,
    accountId: account._id,
    userId,
    kind: "revoke",
    amount: -amount,
    balanceAfter: updated.balance,
    actorUserId,
    actorName,
    reason: reason || null,
    idempotencyKey: `revoke:${account._id}:${uniqueStamp()}`,
  });

  return updated;
}

/**
 * Moves credits between two holders inside one organization — the pool out
 * to a member, or a member's unspent balance back to the pool.
 *
 * This is what an organization admin does, and it is deliberately not a
 * grant: it can only move credit the organization already has. An admin who
 * could mint their own would have an unlimited budget, so issuing new credit
 * stays with platform staff.
 *
 * The debit is taken first and guarded on `available`, so a transfer can
 * never leave the source overdrawn — and if the credit that follows fails,
 * the ledger holds the debit alone, which the pair of entries makes visible
 * rather than silently losing the difference.
 *
 * `from`/`to` are user ids, or null for the organization's pool.
 */
async function transfer({ tenantId, fromUserId, toUserId, amount, actorUserId, actorName, reason }) {
  // Independent of each other — one round trip, not two.
  const [source, target] = await Promise.all([
    CreditAccount.ensure(tenantId, fromUserId),
    CreditAccount.ensure(tenantId, toUserId),
  ]);

  const debited = await CreditAccount.debit(source._id, amount);
  if (!debited) throw new InsufficientCreditsError(amount, source.available);

  const stamp = uniqueStamp();
  const common = { tenantId, actorUserId, actorName, reason: reason || null };

  await record({
    ...common,
    accountId: source._id,
    userId: fromUserId,
    kind: "transfer_out",
    amount: -amount,
    balanceAfter: debited.balance,
    idempotencyKey: `transfer_out:${source._id}:${stamp}`,
  });

  const credited = await CreditAccount.credit(target._id, amount);

  await record({
    ...common,
    accountId: target._id,
    userId: toUserId,
    kind: "transfer_in",
    amount,
    balanceAfter: credited.balance,
    idempotencyKey: `transfer_in:${target._id}:${stamp}`,
  });

  return { source: debited, target: credited };
}

// ── daily allowance ──────────────────────────────────────────────────────

const DEFAULT_TIMEZONE = "Asia/Kolkata";

/** Today's date in `timeZone` as "YYYY-MM-DD" — en-CA formats that way natively. */
function dayKey(timeZone = DEFAULT_TIMEZONE, at = new Date()) {
  const format = (zone) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  try {
    return format(timeZone);
  } catch {
    return format(DEFAULT_TIMEZONE);
  }
}

async function timezoneFor(tenantId) {
  const tenant = await Tenant.findById(tenantId).select("timezone").lean();
  return tenant?.timezone || DEFAULT_TIMEZONE;
}

/**
 * Starts a new day for one account on a daily allowance: everything still
 * spendable goes back to the pool, then the allowance comes out of the pool
 * (as much of it as the pool can cover).
 *
 * Runs at most once per account per day. The claim — setting `lastResetOn`
 * guarded on it not already being today — is the lock, so the scheduled
 * pass, a lazy check before a run, and a second worker can all call this at
 * once and only one of them does anything. Credits frozen by a run in flight
 * are left alone; that run still has to settle against them.
 *
 * `force` skips the once-a-day guard, for an admin setting or changing the
 * allowance mid-day; its ledger keys carry a timestamp so a second reset on
 * the same day is recorded rather than dropped as a duplicate.
 *
 * @returns the account after the reset, or null when nothing was due.
 */
async function applyDailyReset(tenantId, userId, timeZone, { force = false } = {}) {
  if (!userId) return null;
  const today = dayKey(timeZone || (await timezoneFor(tenantId)));

  // "before", so the key below can name the day being left as well as the
  // day being entered — each transition is then its own ledger entry, even
  // if `lastResetOn` is ever rewound and the same date comes round twice.
  const claimed = await CreditAccount.findOneAndUpdate(
    { tenantId, userId, dailyAllowance: { $ne: null }, ...(force ? {} : { lastResetOn: { $ne: today } }) },
    { $set: { lastResetOn: today } },
    { returnDocument: "before" }
  );
  if (!claimed) return null;
  const keyDay = force ? `${today}:${Date.now()}` : `${claimed.lastResetOn || "start"}>${today}`;

  const pool = await CreditAccount.ensure(tenantId, null);
  const actorName = "Daily allowance";

  // Sweep: zero `available` and take the same off `balance` in one update,
  // reading back what was swept — a separate read-then-debit could race a
  // hold taken in between.
  const before = await CreditAccount.findOneAndUpdate(
    { _id: claimed._id },
    [{ $set: { balance: { $subtract: ["$balance", "$available"] }, available: 0 } }],
    // Mongoose 9 refuses an array update unless asked for it explicitly.
    { returnDocument: "before", updatePipeline: true }
  );
  const swept = before?.available ?? 0;

  if (swept > 0) {
    const poolAfter = await CreditAccount.credit(pool._id, swept);
    await record({
      tenantId, accountId: claimed._id, userId, kind: "daily_sweep", amount: -swept,
      balanceAfter: before.balance - swept, actorName, reason: `unused credits returned to the pool (${today})`,
      idempotencyKey: `daily_sweep:${claimed._id}:${keyDay}`,
    });
    await record({
      tenantId, accountId: pool._id, userId: null, kind: "daily_sweep", amount: swept,
      balanceAfter: poolAfter.balance, actorName, reason: `returned by a member on a daily allowance (${today})`,
      idempotencyKey: `daily_sweep:${pool._id}:${claimed._id}:${keyDay}`,
    });
  }

  // Top up. Re-read the pool and retry once: another member's top-up may
  // have spent some of it between the read and the guarded debit.
  let given = 0;
  let poolAfter = null;
  for (let attempt = 0; attempt < 2 && !poolAfter; attempt++) {
    const fresh = await CreditAccount.findById(pool._id).select("available").lean();
    given = Math.min(claimed.dailyAllowance, fresh?.available ?? 0);
    if (given <= 0) break;
    poolAfter = await CreditAccount.debit(pool._id, given);
  }

  if (!poolAfter) {
    if (claimed.dailyAllowance > 0) {
      console.warn(`[credits] daily allowance for user ${userId} not paid: organization pool is empty`);
    }
    return CreditAccount.findById(claimed._id);
  }

  const userAfter = await CreditAccount.credit(claimed._id, given);
  const shortfall = given < claimed.dailyAllowance ? ` — pool covered only ${given} of ${claimed.dailyAllowance}` : "";
  await record({
    tenantId, accountId: pool._id, userId: null, kind: "daily_topup", amount: -given,
    balanceAfter: poolAfter.balance, actorName, reason: `daily allowance paid out (${today})${shortfall}`,
    idempotencyKey: `daily_topup:${pool._id}:${claimed._id}:${keyDay}`,
  });
  await record({
    tenantId, accountId: claimed._id, userId, kind: "daily_topup", amount: given,
    balanceAfter: userAfter.balance, actorName, reason: `daily allowance (${today})${shortfall}`,
    idempotencyKey: `daily_topup:${claimed._id}:${keyDay}`,
  });

  return userAfter;
}

/**
 * Turns a member's daily allowance on (with an amount) or off (null).
 *
 * Turning it on, or changing the amount, resets the account straight away
 * rather than waiting for tomorrow — the admin who sets 2,000 expects the
 * member to have 2,000 now. Turning it off leaves the balance as it is.
 */
async function setDailyAllowance({ tenantId, userId, amount, actorUserId }) {
  const account = await CreditAccount.ensure(tenantId, userId);

  await CreditAccount.updateOne(
    { _id: account._id },
    {
      $set: {
        dailyAllowance: amount,
        dailyAllowanceSetBy: actorUserId || null,
        dailyAllowanceUpdatedAt: new Date(),
      },
    }
  );

  if (amount !== null) await applyDailyReset(tenantId, userId, null, { force: true });
  return CreditAccount.findById(account._id);
}

/** The account with today's allowance in it. The database is asked for a reset only when today's hasn't happened. */
async function toppedUp(account) {
  if (account?.dailyAllowance == null) return account;
  const timeZone = await timezoneFor(account.tenantId);
  if (account.lastResetOn === dayKey(timeZone)) return account;
  return (await applyDailyReset(account.tenantId, account.userId, timeZone)) || account;
}

/** The nightly pass: every account on an allowance, in its own organization's day. */
async function runDailyResets() {
  const accounts = await CreditAccount.find({ dailyAllowance: { $ne: null }, userId: { $ne: null } })
    .select("tenantId userId lastResetOn")
    .lean();
  if (!accounts.length) return 0;

  const tenantIds = [...new Set(accounts.map((a) => String(a.tenantId)))];
  const tenants = await Tenant.find({ _id: { $in: tenantIds } }).select("timezone").lean();
  const zoneByTenant = new Map(tenants.map((t) => [String(t._id), t.timezone || DEFAULT_TIMEZONE]));

  let done = 0;
  for (const account of accounts) {
    const tz = zoneByTenant.get(String(account.tenantId)) || DEFAULT_TIMEZONE;
    if (account.lastResetOn === dayKey(tz)) continue;
    try {
      if (await applyDailyReset(account.tenantId, account.userId, tz)) done++;
    } catch (err) {
      console.error(`[credits] daily reset failed for user ${account.userId}:`, err.message);
    }
  }
  return done;
}

/** Runs `runDailyResets` now and every `intervalMs`. Safe in several processes at once — the claim is per account per day. */
function startDailyResetScheduler(intervalMs = 5 * 60 * 1000) {
  const tick = () =>
    runDailyResets()
      .then((n) => n && console.log(`[credits] daily allowance reset for ${n} account(s)`))
      .catch((err) => console.error("[credits] daily reset pass failed:", err.message));
  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

module.exports = {
  toppedUp,
  setDailyAllowance,
  startDailyResetScheduler,
  totalsByTenant,
  givenByTenant,
  balancesByUser,
  transfer,
  quote,
  holdForRun,
  attachJob,
  settleRun,
  refundRun,
  grant,
  revoke,
};
