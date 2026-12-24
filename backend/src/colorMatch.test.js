// node --test src/colorMatch.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");

// Stand-ins for everything outside the app, in place before the jobs load it.
let painted;
let saved;
Object.assign(require("./aiRouting"), {
  loadTenantOrThrow: async () => ({ _id: "t" }),
  routeProviderCall: async () => ({ output: painted, providerId: "p" }),
});
Object.assign(require("./generationService"), {
  recordGeneration: async (row) => {
    saved = row.outputImages[0].image;
    return { outputs: [], conversationId: "c", generationId: "g" };
  },
});
require("./storage/thumbnail").createLivePreview = async () => null;
require("./models/user").findById = async () => ({ _id: "u", name: "Asha" });

const { matchColour } = require("./services/colorMatch");
const { getJobHandler } = require("./jobs/registry");
const { TEXT_TO_SKETCH_JOB } = require("./jobs/sketchTools");
const { CHAT_TO_EDIT_JOB } = require("./jobs/chatToEdit");
const { CLEANING_JOB } = require("./jobs/cleaning");

const bytes = (image) => Buffer.from(image.base64, "base64");
const png = async (image) => ({ mimeType: "image/png", base64: (await image.png().toBuffer()).toString("base64") });
const draw = (inside, back) =>
  png(sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="${back}"/>${inside}</svg>`)));
const shade = (id, from, to) => `<linearGradient id="${id}" x2="1" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;

/** A neck between dark hair, with a chain across it. */
const worn = (chain, width = 9) =>
  draw(
    `${shade("skin", "#e3c3a6", "#a87f63")}<rect width="256" height="256" fill="url(#skin)"/><path d="M0 0H50V256H0ZM206 0H256V256H206Z" fill="#2b1a14"/><path d="M60 40Q128 230 196 40" fill="none" stroke="${chain}" stroke-width="${width}"/>`,
    "#fff"
  );
/** A ring on white, from its highlights to the metal's own colour. */
const ring = (highlight, metal) =>
  draw(`${shade("metal", highlight, metal)}<circle cx="128" cy="136" r="70" fill="none" stroke="url(#metal)" stroke-width="30"/>`, "#fff");

/** What an image model does to a picture on each pass, as measured on a real chat: all of it a little pinker, bar the jewellery. */
async function redrawn(image, piece = null, tint = [6, -2, 4]) {
  const { data, info } = await sharp(bytes(image)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const jewel = piece && [1, 3, 5].map((at) => parseInt(piece.slice(at, at + 2), 16));
  for (let i = 0; i < data.length; i += 3) {
    if (jewel?.every((value, channel) => Math.abs(data[i + channel] - value) < 30)) continue;
    for (let channel = 0; channel < 3; channel++) data[i + channel] = Math.max(0, Math.min(255, data[i + channel] + tint[channel]));
  }
  return png(sharp(data, { raw: info }));
}

async function pixel(image, x, y) {
  const { data, info } = await sharp(bytes(image)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * 3;
  return [...data.subarray(at, at + 3)];
}
async function sameColour(image, like, [x, y], within = 2) {
  const [got, want] = [await pixel(image, x, y), await pixel(like, x, y)];
  assert.ok(got.every((value, channel) => Math.abs(value - want[channel]) <= within), `at ${x},${y}: got ${got}, want ${want}`);
}
const SKIN = [128, 60];
const HAIR = [20, 128];
const CHAIN = [128, 135];

/** Someone standing in front of a wall, filling the middle of the frame. */
const portrait = (wall) => draw(`${shade("skin", "#e3c3a6", "#a87f63")}<rect x="90" width="76" height="256" fill="url(#skin)"/>`, wall);

const SILVER = "#c9c9cf";
const GOLD = "#d4a63a";
const silver = worn(SILVER);
const gold = worn(GOLD);
const yellowRing = ring("#fdf6e8", GOLD);

test("an edit's pink is taken out, and what it changed keeps its new colour", async () => {
  const model = await redrawn(await gold, GOLD);
  const out = await matchColour(model, await silver, "replace the chain. Keep the lighting and the background identical to the original image");
  await sameColour(out, await silver, SKIN);
  await sameColour(out, await silver, HAIR);
  await sameColour(out, model, CHAIN, 1);
});

test("ten edits later skin and hair are the original's, and white metal hasn't gone green", async () => {
  let picture = await silver;
  for (let edit = 0; edit < 10; edit++) picture = await matchColour(await redrawn(picture, SILVER), picture);
  for (const place of [SKIN, HAIR, CHAIN]) await sameColour(picture, await silver, place);
});

test("another light or background that was asked for stays, and only the pink comes out of it", async () => {
  const warmer = await redrawn(await silver, SILVER, [12, 2, -12]);
  const out = await matchColour(await redrawn(warmer, SILVER), await silver, "make the light warmer but keep the pink background");
  await sameColour(out, warmer, SKIN, 4);

  const complaint = await matchColour(await redrawn(await silver), await silver, "the skin has a pink tone, fix it");
  await sameColour(complaint, await silver, SKIN, 4);

  const model = await redrawn(await portrait("#2f5a45"));
  const moved = await matchColour(model, await portrait("#e6ded2"), "change the background to dark green");
  await sameColour(moved, await portrait("#e6ded2"), SKIN, 3);
  await sameColour(moved, model, [20, 128], 1);
});

test("a colour the edit was for is never undone, whatever words asked for it", async () => {
  const left = async (output, reference, instruction) => assert.equal(await matchColour(output, reference, instruction), output);
  await left(await ring("#fdf1ec", "#d6a08c"), await yellowRing); // yellow gold made rose
  await left(await ring("#fdf6e0", "#dca82c"), await yellowRing); // a richer yellow
  await left(await silver, await redrawn(await redrawn(await silver)), "make her skin look natural");
  for (const wish of ["add a soft pink light", "change background to soft pink, do not change the jewellery"]) await left(await redrawn(await silver), await silver, wish);
  await left(await redrawn(await silver), await yellowRing); // another picture

  // A large piece made another metal on someone: it stays so, and the skin around it still loses its pink.
  const steel = await redrawn(await worn("#a0a8b4", 40), "#a0a8b4");
  const out = await matchColour(steel, await worn(GOLD, 40));
  await sameColour(out, steel, CHAIN, 1);
  await sameColour(out, await silver, SKIN);
});

test("a piece put on a person is held to the person's photo, whichever picture that is", async () => {
  // Their nearly white wall is close to the white around the ring as well.
  const person = await portrait("#f7f7f7");
  for (const pictures of [[await yellowRing, person], [person, await yellowRing]]) await sameColour(await matchColour(await redrawn(person), pictures), person, SKIN);
});

test("a cut-out keeps its empty background, and a JPEG the size it came", async () => {
  const cut = async (image) => {
    const { data, info } = await sharp(bytes(image)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) if (Math.min(data[i], data[i + 1], data[i + 2]) > 248) data[i + 3] = 0;
    return png(sharp(data, { raw: info }));
  };
  const lifted = await matchColour(await cut(await redrawn(await yellowRing)), await yellowRing);
  await sameColour(lifted, await yellowRing, [177, 185]);
  assert.equal((await sharp(bytes(lifted)).stats()).isOpaque, false);

  const jpeg = { mimeType: "image/jpeg", base64: (await sharp(bytes(await redrawn(await silver))).jpeg({ quality: 98 }).toBuffer()).toString("base64") };
  const photo = await matchColour(jpeg, await silver);
  await sameColour(photo, await silver, SKIN, 3);
  const { format, chromaSubsampling } = await sharp(bytes(photo)).metadata();
  assert.deepEqual([photo.mimeType, format, chromaSubsampling], ["image/jpeg", "jpeg", "4:2:0"]);
});

test("every tool's edits go through it", async () => {
  const image = await silver;
  const run = async (type, data) => {
    painted = await redrawn(await gold, GOLD);
    const noop = async () => {};
    await getJobHandler(type)({ job: { userId: "u" }, data, setProgress: noop, withProgress: (_, work) => work({ stepDone: noop }) });
    await sameColour(saved, image, SKIN);
    await sameColour(saved, painted, CHAIN, 1);
  };
  const instruction = "change the metal to yellow gold";
  await run(TEXT_TO_SKETCH_JOB, { isRefinement: true, refineImage: image, instruction });
  await run(CLEANING_JOB, { isRefinement: true, image, instruction });
  // In a chat: an edit, one with a piece attached, and a piece put on the person in an attached photo.
  await run(CHAT_TO_EDIT_JOB, { image, instruction });
  await run(CHAT_TO_EDIT_JOB, { image, instruction: "use this chain", references: [{ image: await yellowRing, role: "piece" }] });
  await run(CHAT_TO_EDIT_JOB, { image: await yellowRing, instruction: "put it on her", references: [{ image, role: "wear" }] });
});
