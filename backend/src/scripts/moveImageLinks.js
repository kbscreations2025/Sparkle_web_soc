/**
 * One-off, January 2027: the pictures moved from the `select-images` bucket to
 * `sparkle-images`, under the same file names. Points every saved link at the
 * new bucket, in every collection.
 *
 *   node src/scripts/moveImageLinks.js           # dry run: counts what would change
 *   node src/scripts/moveImageLinks.js --apply   # writes it
 *
 * A picture that isn't in the new bucket shows "No image" from then on
 * (frontend/instrumentation-client.ts), until it is copied there. Each record
 * is copied to BACKUP_DIR before it is changed, and is skipped if someone
 * changed it in the meantime. Safe to run again, which catches links saved by a
 * server that was still on the old bucket.
 *
 * A server whose R2_PUBLIC_URL is still the old address won't edit or download
 * these pictures, and drops a lookbook's photos when it is saved. Local dev
 * shares the production database, so --apply changes production.
 */
require("dotenv").config();
const fs = require("fs");
const os = require("os");
const path = require("path");
const mongoose = require("mongoose");
const config = require("../config");

const OLD = "https://pub-9c2334d76b1349db8314eeaed7eb5dcf.r2.dev";
const NEW = "https://pub-af99dd9b95a04984b00b07612649493d.r2.dev";
const OLD_BUCKET = "select-images";
const NEW_BUCKET = "sparkle-images";
const BACKUP_DIR = path.join(os.homedir(), `sparkle-links-backup-${Date.now()}`);
const BATCH = 500;

/** What changes in one record, as dotted path → value, before and after. */
function changesIn(record) {
  const was = {};
  const now = {};
  const walk = (value, at) => {
    if (value === OLD_BUCKET || (typeof value === "string" && value.startsWith(`${OLD}/`))) {
      was[at] = value;
      now[at] = value === OLD_BUCKET ? NEW_BUCKET : NEW + value.slice(OLD.length);
    } else if (Array.isArray(value) || value?.constructor === Object) {
      for (const [name, child] of Object.entries(value)) walk(child, at ? `${at}.${name}` : name);
    }
  };
  walk(record, "");
  return { was, now };
}

async function main() {
  const apply = process.argv.includes("--apply");
  await mongoose.connect(config.mongoUri, {
    dbName: config.mongoDbName,
    serverSelectionTimeoutMS: 10000,
    autoIndex: false,
    compressors: ["zlib"],
  });
  const { db } = mongoose.connection;
  if (apply) fs.mkdirSync(BACKUP_DIR);

  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    const collection = db.collection(name);
    let records = 0;
    let links = 0;
    let skipped = 0;
    let batch = [];
    const flush = async () => {
      if (apply && batch.length) {
        fs.appendFileSync(path.join(BACKUP_DIR, `${name}.bson`), Buffer.concat(batch.map(({ raw }) => raw)));
        const { matchedCount } = await collection.bulkWrite(
          batch.map(({ _id, was, now }) => ({ updateOne: { filter: { _id, ...was }, update: { $set: now } } })),
          { ordered: false }
        );
        skipped += batch.length - matchedCount;
      }
      batch = [];
    };

    // Raw bytes: most records are only searched, and the ones that change are backed up exactly as they were.
    for await (const raw of collection.find({}, { raw: true })) {
      if (!raw.includes(OLD) && !raw.includes(OLD_BUCKET)) continue;
      const record = mongoose.mongo.BSON.deserialize(raw);
      const { was, now } = changesIn(record);
      if (!Object.keys(now).length) continue;
      records += 1;
      links += Object.keys(now).length;
      batch.push({ raw, _id: record._id, was, now });
      if (batch.length === BATCH) await flush();
    }
    await flush();
    if (records) console.log(`${name}: ${links} changes in ${records} records${skipped ? `, ${skipped} changed meanwhile: run again` : ""}`);
  }

  console.log(apply ? `Written. The records as they were: ${BACKUP_DIR}` : "Dry run — nothing written. Run again with --apply to write it.");
  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { changesIn };
