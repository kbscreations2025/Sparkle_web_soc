// node --test src/scripts/moveImageLinks.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { Types } = require("mongoose");
const { changesIn } = require("./moveImageLinks");

const OLD = "https://pub-9c2334d76b1349db8314eeaed7eb5dcf.r2.dev";
const NEW = "https://pub-af99dd9b95a04984b00b07612649493d.r2.dev";

test("every old link moves, however deep it sits, and nothing else changes", () => {
  const run = {
    _id: new Types.ObjectId(),
    createdAt: new Date(0),
    previewUrl: null,
    request: {
      prompt: "polish the gold",
      inputAssets: [{ url: `${OLD}/sparkle1/a.png`, thumbnailUrl: `${OLD}/sparkle1/a_thumb.webp`, mimeType: "image/png" }],
    },
    sources: [["https://example.com/sparkle1/a.png", `${NEW}/sparkle1/a.png`, `${OLD}/sparkle1/a.png`]],
  };

  assert.deepEqual(changesIn(run), {
    was: {
      "request.inputAssets.0.url": `${OLD}/sparkle1/a.png`,
      "request.inputAssets.0.thumbnailUrl": `${OLD}/sparkle1/a_thumb.webp`,
      "sources.0.2": `${OLD}/sparkle1/a.png`,
    },
    now: {
      "request.inputAssets.0.url": `${NEW}/sparkle1/a.png`,
      "request.inputAssets.0.thumbnailUrl": `${NEW}/sparkle1/a_thumb.webp`,
      "sources.0.2": `${NEW}/sparkle1/a.png`,
    },
  });
});

test("the recorded bucket name follows", () => {
  const { now } = changesIn({ s3Bucket: "select-images", images: [{ r2Bucket: "select-images" }] });
  assert.deepEqual(now, { s3Bucket: "sparkle-images", "images.0.r2Bucket": "sparkle-images" });
});
