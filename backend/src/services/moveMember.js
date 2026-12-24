/**
 * Moving a person, with their work, from one organization to another.
 *
 * The person's row keeps its id, so their sign-in and permissions carry over;
 * every record of their work is re-labelled with the new organization. Picture
 * files stay where they are: rows store their full key, so links keep working.
 *
 * Stays behind: the credit ledger and audit log (the old organization's books),
 * and anything owned by the organization itself (AI keys, custom words).
 */
const Tenant = require("../models/tenant");
const User = require("../models/user");
const Job = require("../models/job");
const Asset = require("../models/asset");
const Conversation = require("../models/conversation");
const Generation = require("../models/generation");
const MarketingKit = require("../models/marketingKit");
const Lookbook = require("../models/lookbook");
const LookbookSlug = require("../models/lookbookSlug");
const LookbookEvent = require("../models/lookbookEvent");
const LookbookTemplate = require("../models/lookbookTemplate");
const LifestyleModel = require("../models/lifestyleModel");
const Notification = require("../models/notification");
const CreditAccount = require("../models/creditAccount");
const credit = require("./credits");

class MoveRefused extends Error {}

const OWNED = [
  ["pictures and videos", Asset, "userId"],
  ["chats", Conversation, "userId"],
  ["generations", Generation, "userId"],
  ["jobs", Job, "userId"],
  ["marketing kits", MarketingKit, "userId"],
  ["lookbooks", Lookbook, "userId"],
  ["lookbook templates", LookbookTemplate, "createdBy"],
  ["saved models", LifestyleModel, "userId"],
  ["notifications", Notification, "userId"],
];

async function moveMember({ memberId, organizationId, actor = {}, dryRun = true }) {
  const member = await User.findOne({ _id: memberId, deletedAt: null });
  if (!member) throw new MoveRefused("that person was not found");
  const from = member.tenantId;
  const target = await Tenant.findOne({ _id: organizationId, deletedAt: null });
  if (!target) throw new MoveRefused("that organization was not found");
  if (String(target._id) === String(from)) throw new MoveRefused("they are already in that organization");

  // Removed rows count: one still holds the email in the unique index.
  const taken = await User.exists({
    tenantId: target._id,
    $or: [{ email: member.email }, ...(member.authUserId ? [{ authUserId: member.authUserId }] : [])],
  });
  if (taken) throw new MoveRefused(`${target.name} already has a record for ${member.email} (current or removed)`);

  if (await Job.exists({ userId: member._id, status: { $in: ["queued", "running"] } })) {
    throw new MoveRefused("they have a generation running. Try again when it finishes");
  }
  const account = await CreditAccount.findOne({ tenantId: from, userId: member._id });
  if (account?.reserved > 0) throw new MoveRefused("they have credits held by a running job. Try again shortly");

  const counts = await Promise.all(OWNED.map(([, Model, field]) => Model.countDocuments({ [field]: member._id })));
  const summary = {
    to: target.name,
    moves: Object.fromEntries(OWNED.map(([label], i) => [label, counts[i]])),
    creditsReturned: account?.available ?? 0,
    dailyAllowance: account?.dailyAllowance ?? null,
  };
  if (dryRun) return summary;

  // Every step can safely run again, and the person's own row changes last, so
  // a move that fails part way is finished by running it once more.
  const by = { actorUserId: actor.userId, actorName: actor.name };
  if (account) {
    // The allowance goes off first, or the nightly reset refills it from the old pool.
    if (account.dailyAllowance !== null) {
      await credit.setDailyAllowance({ tenantId: from, userId: member._id, amount: null, actorUserId: actor.userId });
    }
    if (account.available > 0) {
      await credit.transfer({
        ...by,
        tenantId: from,
        fromUserId: member._id,
        toUserId: null,
        amount: account.available,
        reason: `moved to ${target.name}`,
      });
    }
  }

  const lookbooks = await Lookbook.distinct("_id", { userId: member._id });
  for (const Model of [LookbookSlug, LookbookEvent]) {
    await Model.updateMany({ lookbookId: { $in: lookbooks } }, { tenantId: target._id }, { timestamps: false });
  }
  for (const [, Model, field] of OWNED) {
    await Model.updateMany({ [field]: member._id }, { tenantId: target._id }, { timestamps: false });
  }

  // Colleagues left behind who could see this person's results no longer can.
  const peers = await User.find({ tenantId: from, "dataScope.userIds": member._id });
  for (const peer of peers) {
    const userIds = peer.dataScope.userIds.filter((id) => String(id) !== String(member._id));
    peer.applyGrants({
      dataScope: userIds.length ? { kind: "selected", userIds } : { kind: "own" },
      grantedByUserId: actor.userId,
    });
    await peer.save();
  }

  member.tenantId = target._id;
  // Their reach named people in the old organization.
  member.applyGrants({ dataScope: { kind: "own" }, grantedByUserId: actor.userId });
  await member.save();

  // Best-effort, as when adding someone: an empty pool must not undo the move.
  if (summary.dailyAllowance !== null) {
    try {
      await credit.setDailyAllowance({
        tenantId: target._id,
        userId: member._id,
        amount: summary.dailyAllowance,
        actorUserId: actor.userId,
      });
    } catch (err) {
      console.error(`move: could not set ${member.email}'s daily allowance:`, err.message);
    }
  }

  return { ...summary, member, from };
}

module.exports = { moveMember, MoveRefused };
