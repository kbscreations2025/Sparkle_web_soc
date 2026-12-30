// node --test src/services/lookbookPhotos.test.js
const { test, mock } = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const config = require("../config");
config.r2.publicUrl = "https://pics.example";
const r2 = require("../storage/r2");
const Lookbook = require("../models/lookbook");
const { photoUrls, withPhotos, preparePhotos, webKeyFor } = require("./lookbookPhotos");

const url = (name) => `https://pics.example/sparkle1/${name}`;
const photo = (name) => ({ kind: "image", url: url(name), thumbnailUrl: url("t.webp") });
const design = {
  theme: { logo: photo("logo.png") },
  cards: [
    { type: "hero", media: photo("a.png") },
    { type: "gallery", items: [{ media: photo("b.png") }, { media: photo("a.png") }, { media: null }, { media: { kind: "video", url: url("c.mp4") } }] },
  ],
};

test("finds each photo once, in page order; not the logo, not a clip", () => {
  assert.deepEqual(photoUrls(design.cards), [url("a.png"), url("b.png")]);
});

test("a photo gains its copy wherever it is used, and the saved design is left alone", () => {
  const before = JSON.stringify(design);
  const out = withPhotos(design, [{ url: url("a.png"), webUrl: "W", webWidth: 9, blur: "B" }]);
  assert.equal(out.cards[0].media.webUrl, "W");
  assert.equal(out.cards[1].items[1].media.blur, "B");
  assert.equal(out.cards[1].items[1].media.thumbnailUrl, url("t.webp"));
  assert.equal(out.cards[1].items[0].media.webUrl, undefined);
  assert.equal(JSON.stringify(design), before);
  assert.equal(withPhotos(design, undefined), design);
});

test("makes only what is missing, once, and one failure doesn't stop the rest", async () => {
  const solid = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: "#caa" } }).png().toBuffer();
  const cutout = await sharp({ create: { width: 300, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const files = { "a.png": solid, "cut.png": cutout };
  mock.method(console, "error", () => {});
  const fetched = mock.method(globalThis, "fetch", async (from) => {
    const file = files[from.split("/").pop()];
    return file ? new Response(file) : new Response("", { status: 404 });
  });
  const upload = mock.method(r2, "uploadObject", async () => {});
  const saved = [];
  mock.method(Lookbook, "updateOne", async (filter, change) => saved.push(change.$push["published.photos"]));
  const doc = { _id: "x", published: { publishedAt: new Date(1), photos: [{ url: url("old.png") }], design: { cards: [{ media: photo("old.png") }, { media: photo("gone.png") }, { media: photo("a.png") }, { media: photo("cut.png") }] } } };
  preparePhotos(doc);
  await preparePhotos(doc);
  assert.equal(fetched.mock.callCount(), 3);
  assert.deepEqual(saved.map((entry) => entry.url), [url("a.png"), url("cut.png")]);
  assert.equal(saved[0].webUrl, url("a_web.webp"));
  assert.equal(saved[0].webWidth, 2048);
  assert.match(saved[0].blur, /^data:image\/webp;base64,/);
  assert.ok(saved[0].blur.length < 1000);
  assert.equal(saved[1].webWidth, 300);
  assert.equal(saved[1].blur, null);
  assert.equal(upload.mock.calls[0].arguments[0], webKeyFor("sparkle1/a.png"));
  mock.restoreAll();
});
