const test = require("node:test");
const assert = require("node:assert/strict");

const { designNoKey, designNoPattern } = require("./details");
const Generation = require("./models/generation");
const { correctTerms } = require("./services/promptVocabulary");
const config = require("./config");
const { resolveInlineImage } = require("./generationService");

const finds = (typed, stored) => new RegExp(designNoPattern(typed)).test(designNoKey(stored));

test("a design number is found by any part of it, but one or two characters only by its start", () => {
  assert.ok(finds("FRE-6782", "FV FRE-6782"));
  assert.ok(finds("6782", "FV FRE-6782"));
  assert.ok(finds("r-12", "R1203"));
  assert.ok(finds("FV", "FV FRE-6782"));
  assert.ok(!finds("82", "FV FRE-6782"));
  assert.equal(designNoPattern("--"), null);
});

test("typos are corrected, real words are left alone", async (t) => {
  t.mock.method(Generation, "distinct", async () => ["anything on the diamond", "Baugtte diamond stone"]);
  assert.deepEqual(await correctTerms("tenant", ["nothing", "diamnd", "baguette", "ston"]), ["nothing", "diamond", "baugtte", "ston"]);
});

test("only pictures in our own bucket are fetched", async (t) => {
  t.mock.property(config.r2, "publicUrl", "https://pictures.example");
  const fetched = t.mock.method(globalThis, "fetch", async () => new Response("x", { headers: { "content-type": "image/png" } }));

  for (const url of ["http://169.254.169.254/latest/meta-data", "https://pictures.example.evil.test/a.png", "http://localhost:4000/"]) {
    assert.equal(await resolveInlineImage(url), null);
  }
  assert.equal(fetched.mock.callCount(), 0);

  assert.equal((await resolveInlineImage("https://pictures.example/a.png")).mimeType, "image/png");
  assert.equal((await resolveInlineImage("data:image/png;base64,eA==")).base64, "eA==");
});
