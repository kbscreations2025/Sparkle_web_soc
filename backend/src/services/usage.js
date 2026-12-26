/**
 * What each person has made and what it cost: runs and pictures from the
 * generations, Sparkle coins from settled charges, and the providers' dollars
 * from the rate on the price each charge was made under. A charge made under a
 * price with no rate takes the rate priced for that model and quality now, so
 * entering one on the Pricing page fills in past runs too.
 */
const config = require("../config");
const Generation = require("../models/generation");
const CreditLedger = require("../models/creditLedger");
const CreditPricingRule = require("../models/creditPricingRule");
const User = require("../models/user");
const Tenant = require("../models/tenant");

const EMPTY = { runs: 0, inputs: 0, images: 0, videos: 0, coins: 0, providerUsd: 0 };

/** A rule's provider rate in dollars, or null when there is none to go by. */
function usdRate(rule) {
  if (rule?.providerRate == null) return null;
  const currency = rule.providerCurrency || "USD";
  if (currency === "USD") return rule.providerRate;
  return currency === "INR" ? rule.providerRate / config.usdToInr : null;
}

/** `made` and `charged` rows, merged per person and per tool + model, and again per day for the charts. */
function summarise(made, charged, rules, current = new Map()) {
  const people = new Map();
  // shortcut: one row per person, tool, model and day in one response, group by month here if it gets heavy.
  const days = new Map();
  const dayFor = (userId, day, row) => {
    const key = `${userId}|${row.tool}|${row.model}|${day}`;
    if (!days.has(key)) days.set(key, { userId: String(userId), day, row, unpricedCoins: 0, ...EMPTY });
    return days.get(key);
  };
  const rowFor = (userId, tool, model) => {
    const id = String(userId);
    if (!people.has(id)) people.set(id, new Map());
    const rows = people.get(id);
    const key = `${tool}|${model}`;
    if (!rows.has(key)) rows.set(key, { tool, model, label: model, unpricedCoins: 0, ...EMPTY });
    return rows.get(key);
  };

  for (const { _id, label, ...counts } of made) {
    const row = rowFor(_id.userId, _id.tool, _id.model);
    if (label) row.label = label;
    const daily = dayFor(_id.userId, _id.day, row);
    for (const field of ["runs", "inputs", "images", "videos"]) {
      row[field] += counts[field];
      daily[field] += counts[field];
    }
  }
  for (const { _id, coins, units } of charged) {
    const row = rowFor(_id.userId, _id.tool, _id.model);
    const rate = usdRate(rules.get(String(_id.ruleId))) ?? usdRate(current.get(`${_id.model}|${_id.quality ?? null}`));
    for (const sum of [row, dayFor(_id.userId, _id.day, row)]) {
      sum.coins += coins;
      if (rate === null) sum.unpricedCoins += coins;
      else sum.providerUsd += units * rate;
    }
  }

  return [...people].map(([userId, rows]) => {
    const breakdown = [...rows.values()].sort((a, b) => b.coins - a.coins || b.runs - a.runs);
    const totals = { ...EMPTY, unpricedCoins: 0 };
    for (const row of breakdown) for (const field of Object.keys(totals)) totals[field] += row[field];
    const own = [...days.values()].filter((entry) => entry.userId === userId);
    return {
      userId,
      ...totals,
      breakdown,
      days: own.map(({ row, userId: _, ...sums }) => ({ tool: row.tool, label: row.label, ...sums })),
    };
  });
}

/** `from` and `to` are "YYYY-MM-DD" days in India, both included. */
async function usageReport({ from, to, tenantId } = {}) {
  const createdAt = {
    ...(from && { $gte: new Date(`${from}T00:00:00+05:30`) }),
    ...(to && { $lte: new Date(`${to}T23:59:59.999+05:30`) }),
  };
  // By the person's organization today, so someone moved keeps their whole history.
  const users = await User.find(tenantId ? { tenantId } : {}).select("name email tenantId deletedAt").lean();
  const match = {
    ...(tenantId && { userId: { $in: users.map((user) => user._id) } }),
    ...((from || to) && { createdAt }),
  };
  const day = { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "+05:30" } };
  const size = (path, cond) => ({ $size: { $filter: { input: { $ifNull: [path, []] }, as: "a", cond } } });

  const [made, charged] = await Promise.all([
    // Deleted runs included: they were still paid for.
    Generation.aggregate([
      { $match: { ...match, status: "completed" } },
      {
        $group: {
          _id: { userId: "$userId", tool: "$tool", model: "$model.modelId", day },
          label: { $first: "$model.modelLabel" },
          runs: { $sum: 1 },
          inputs: { $sum: { $size: { $ifNull: ["$request.inputAssets", []] } } },
          images: { $sum: size("$response.outputAssets", { $ne: ["$$a.type", "video"] }) },
          videos: { $sum: size("$response.outputAssets", { $eq: ["$$a.type", "video"] }) },
        },
      },
    ]),
    CreditLedger.aggregate([
      { $match: { ...match, kind: "settle" } },
      {
        $group: {
          _id: { userId: "$userId", tool: "$tool", model: "$modelId", quality: "$quality", ruleId: "$pricingRuleId", day },
          coins: { $sum: { $multiply: ["$amount", -1] } },
          units: { $sum: "$units" },
        },
      },
    ]),
  ]);

  const [rules, priced, tenants] = await Promise.all([
    CreditPricingRule.find({ _id: { $in: charged.map((row) => row._id.ruleId).filter(Boolean) } }).lean(),
    CreditPricingRule.find({ effectiveTo: null, tenantId: null, providerRate: { $ne: null } }).lean(),
    Tenant.find().select("name").lean(),
  ]);
  const userById = new Map(users.map((user) => [String(user._id), user]));
  const orgName = new Map(tenants.map((tenant) => [String(tenant._id), tenant.name]));

  const byId = new Map(rules.map((rule) => [String(rule._id), rule]));
  const current = new Map(priced.map((rule) => [`${rule.modelId}|${rule.quality ?? null}`, rule]));

  return summarise(made, charged, byId, current).map((row) => {
    const user = userById.get(row.userId);
    return {
      ...row,
      name: user?.name || user?.email || "Unknown",
      email: user?.email || "",
      organization: orgName.get(String(user?.tenantId)) || "",
      removed: Boolean(user?.deletedAt),
    };
  });
}

module.exports = { usageReport, summarise };
