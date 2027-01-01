// node --test src/lookbookAccess.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const Lookbook = require("./models/lookbook");
const LookbookSlug = require("./models/lookbookSlug");

// One published page, in memory.
const me = { _id: "64b000000000000000000001", tenantId: "64b000000000000000000002" };
const doc = new Lookbook({ ...me, _id: "64b000000000000000000003", userId: me._id, userName: "Asha", slug: "bridal", status: "published" });
doc.published = { design: { cards: [], meta: { title: "Secret bridal" } }, revision: 0, publishedAt: new Date() };
doc.save = async () => doc;
const query = (value) => ({ select: () => query(value), sort: () => query(value), lean: async () => value, then: (ok, no) => Promise.resolve(value).then(ok, no) });
Lookbook.findOne = (filter) => (filter.userId && filter.userId !== doc.userId.toString() ? query(null) : { select: () => ({ lean: async () => doc.toObject() }), then: (ok) => Promise.resolve(doc).then(ok) });
LookbookSlug.findOne = ({ slug }) => query(slug === "bridal" ? { lookbookId: doc._id, current: true } : null);
LookbookSlug.find = () => query([]);

const { setAccess, readPublished } = require("./services/lookbooks");
const set = (access) => setAccess({ dbUser: me, id: String(doc._id), ...access });

test("a page with a PIN gives nothing away until the PIN is right", async () => {
  const owner = await set({ pin: "4821" });
  assert.equal(owner.hasPin, true);
  assert.doesNotMatch(JSON.stringify(owner), /4821|pinHash/);
  assert.doesNotMatch(doc.access.pinHash, /4821/);
  assert.deepEqual(await readPublished("bridal"), { locked: true, expiresAt: null });
  assert.deepEqual(await readPublished("bridal", "0000"), { wrongPin: true });
  assert.equal((await readPublished("bridal", "4821")).lookbook.title, "Secret bridal");
  // A new last day leaves the PIN alone.
  await set({ expiresAt: new Date(Date.now() + 60_000).toISOString() });
  assert.equal((await readPublished("bridal")).locked, true);
  await set({ pin: null });
  assert.ok((await readPublished("bridal")).lookbook);
});

test("a page closes after its last day, PIN or not", async () => {
  await set({ pin: "4821" });
  doc.access.expiresAt = new Date(Date.now() - 1);
  assert.equal(await readPublished("bridal"), null);
  assert.equal(await readPublished("bridal", "4821"), null);
  await set({ expiresAt: null });
  assert.equal((await readPublished("bridal")).locked, true);
});

test("a bad PIN, a past date and someone else's page are refused", async () => {
  for (const pin of ["123", "123456789", "12a4", ""]) await assert.rejects(set({ pin }), { code: "invalid_pin" });
  for (const expiresAt of ["2020-01-01", "soon"]) await assert.rejects(set({ expiresAt }), { code: "invalid_date" });
  await assert.rejects(setAccess({ dbUser: { ...me, _id: "64b000000000000000000009" }, id: String(doc._id), pin: null }), { code: "not_found" });
});

test("guessing stops after ten wrong PINs, even all at once, and right ones never count", async () => {
  await set({ pin: "4821", expiresAt: null });
  const server = express().use(express.json()).use("/", require("./routes/publicLookbooks")).listen(0);
  const guess = async (pin) =>
    (await fetch(`http://127.0.0.1:${server.address().port}/bridal/unlock`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }) })).status;
  try {
    for (let i = 0; i < 12; i += 1) assert.equal(await guess("4821"), 200);
    const burst = await Promise.all(Array.from({ length: 30 }, () => guess("0000")));
    assert.equal(burst.filter((status) => status === 403).length, 10);
    assert.equal(await guess("4821"), 429);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
