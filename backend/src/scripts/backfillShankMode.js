/**
 * One-off: marks the Shank Retouch runs made before runs recorded their card,
 * so History lists them under Shank Retouch rather than Image Cleaning (see
 * CLEANING_SUBTOOLS in generations.js).
 *
 * A Shank Retouch thread is one whose first pass ran the shank prompt — the
 * old "UNIVERSAL RING SHANK CLEANING" brief or, since 2026-12-03, the studio
 * retouch led by "CLEAN THE RING'S SHANK". Every cleaning run in such a thread
 * gets `request.params.mode = "shank"`, follow-ups included, unless it
 * already carries a mode.
 *
 *   node src/scripts/backfillShankMode.js           # dry run: lists what would change
 *   node src/scripts/backfillShankMode.js --apply   # writes it
 *
 * Local dev shares the production database, so --apply changes production.
 */
require("dotenv").config();
const { connectDb } = require("../db");
const Generation = require("../models/generation");

const SHANK_PROMPT = /UNIVERSAL RING SHANK CLEANING|CLEAN THE RING.S SHANK/;

async function main() {
  const apply = process.argv.includes("--apply");
  await connectDb();

  const firstPasses = await Generation.find({ tool: "cleaning", "request.finalPrompt": { $regex: SHANK_PROMPT } })
    .select("conversationId")
    .lean();
  const threads = [...new Set(firstPasses.map((run) => String(run.conversationId)))];
  const filter = {
    tool: "cleaning",
    conversationId: { $in: threads },
    $or: [{ "request.params.mode": { $exists: false } }, { "request.params.mode": null }],
  };
  const runs = await Generation.find(filter).select("_id conversationId userName createdAt").sort({ createdAt: 1 }).lean();

  console.log(`${threads.length} Shank Retouch thread(s), ${runs.length} run(s) without a mode:`);
  for (const run of runs) console.log(`  ${run._id}  ${run.createdAt.toISOString()}  ${run.userName || ""}`);

  if (!apply) {
    console.log("Dry run — nothing written. Run again with --apply to mark them.");
  } else if (runs.length) {
    const { modifiedCount } = await Generation.updateMany(
      { _id: { $in: runs.map((run) => run._id) } },
      { $set: { "request.params.mode": "shank" } }
    );
    console.log(`Marked ${modifiedCount} run(s) as Shank Retouch.`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
