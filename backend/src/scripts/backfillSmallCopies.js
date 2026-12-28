/**
 * Builds the missing small copy (storage/smallCopy.js) of every stored
 * thumbnail, and clears away small copies whose picture has been deleted.
 *
 *   node src/scripts/backfillSmallCopies.js --limit 50   # a trial run first
 *   node src/scripts/backfillSmallCopies.js
 *
 * Works from the bucket's own listing, so it covers results, kits and models
 * alike and writes nothing to the database. Safe to run again at any time: it
 * only fills gaps, and never touches an original or a thumbnail.
 */
require("dotenv").config();
const { listKeys, getObject, uploadObject, deleteObject } = require("../storage/r2");
const { smallKeyFor, createSmallCopy } = require("../storage/smallCopy");

const CONCURRENCY = 16;

async function main() {
  const at = process.argv.indexOf("--limit");
  const limit = at === -1 ? Infinity : Number(process.argv[at + 1]);
  if (!(limit > 0)) throw new Error("--limit needs a number");

  const thumbs = [];
  const smalls = new Set();
  for await (const key of listKeys()) {
    if (key.endsWith("_thumb.webp")) thumbs.push(key);
    else if (key.endsWith("_small.webp")) smalls.add(key);
  }
  const wanted = new Set(thumbs.map(smallKeyFor));
  // A picture's thumbnail is always stored before its small copy, so one without the other means it was deleted.
  const orphans = [...smalls].filter((key) => !wanted.has(key));
  const todo = thumbs.filter((key) => !smalls.has(smallKeyFor(key))).slice(0, limit);
  console.log(`${thumbs.length} thumbnails, ${smalls.size} small copies, ${todo.length} to build, ${orphans.length} left behind`);

  let done = 0;
  let failed = 0;
  let bytes = 0;
  const each = async (keys, work) => {
    const queue = keys.values();
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        for (const key of queue) {
          try {
            await work(key);
          } catch (err) {
            failed += 1;
            console.error(`  failed ${key}: ${err.message}`);
          }
        }
      })
    );
  };

  await each(todo, async (key) => {
    const small = await createSmallCopy(await getObject(key));
    await uploadObject(smallKeyFor(key), small, "image/webp");
    bytes += small.length;
    done += 1;
    if (done % 1000 === 0) console.log(`  ${done}/${todo.length}`);
  });
  await each(orphans, deleteObject);

  console.log(`done: ${done} built (${Math.round(bytes / Math.max(done, 1) / 1024)} KB average), ${failed} failed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
