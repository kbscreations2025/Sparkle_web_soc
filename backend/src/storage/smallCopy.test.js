const { test, mock } = require("node:test");
const assert = require("node:assert");
const sharp = require("sharp");
const r2 = require("./r2");
const { smallKeyFor, saveSmallCopy } = require("./smallCopy");

const KEY = "sparkle1/tenants/t/users/u/2026/12/c/g/generated/abc_thumb.webp";
const picture = (width, height) => sharp({ create: { width, height, channels: 3, background: "#caa" } }).webp().toBuffer();

test("the small copy sits beside the thumbnail, at most 320px and never enlarged", async () => {
  const upload = mock.method(r2, "uploadObject", async () => {});
  await saveSmallCopy(KEY, await picture(640, 480));
  await saveSmallCopy(KEY, await picture(200, 100));
  const [big, little] = upload.mock.calls.map((call) => call.arguments);
  assert.strictEqual(big[0], KEY.replace("_thumb", "_small"));
  const size = async (buffer) => { const m = await sharp(buffer).metadata(); return [m.width, m.height]; };
  assert.deepStrictEqual(await size(big[1]), [320, 240]);
  assert.deepStrictEqual(await size(little[1]), [200, 100]);
  mock.restoreAll();
});

test("a failed small copy never fails the run that made the picture", async () => {
  mock.method(console, "error", () => {});
  mock.method(r2, "uploadObject", async () => { throw new Error("storage down"); });
  await saveSmallCopy(KEY, await picture(640, 640));
  await saveSmallCopy(KEY, Buffer.from("not a picture"));
  mock.restoreAll();
});

test("only a thumbnail's key is rewritten, so an original can never be taken for a small copy", () => {
  assert.strictEqual(smallKeyFor("sparkle1/x/abc.png"), "sparkle1/x/abc.png");
});
