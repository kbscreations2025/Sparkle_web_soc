// node --test src/views.test.js
const test = require("node:test");
const assert = require("node:assert/strict");

const { detectIntent, viewsAsked, applyIntentToPrompt, describeIntent, firstViewNote } = require("./prompts/intent");
const { buildTurn } = require("./jobs/chatToEdit");

const { CATEGORIES, VIEW_BY_ID, viewIdsFor, buildViewPrompt } = require("./prompts/productViews");

test("every kind of piece in the Views Generator starts from its own views and asks for each one", () => {
  for (const [category, { piece, keyViews }] of Object.entries(CATEGORIES)) {
    const ids = viewIdsFor(category);
    assert.ok(keyViews.length && keyViews.every((id) => ids.includes(id)), category);
    for (const viewId of ids) {
      const prompt = buildViewPrompt({ viewId, photoViews: keyViews.slice(0, 1), category });
      assert.ok(prompt.includes(VIEW_BY_ID.get(viewId).camera) && prompt.includes(`one real ${piece}`), viewId);
    }
  }
});

const image = { mimeType: "image/png", base64: "eA==" };

test("a message that asks for a view is told apart from one that only mentions one", () => {
  const asks = {
    top: ["give top views", "Top veiw please", "topview", "top view of the oval diamond ring", "top view in rose gold", "turn it to top view"],
    bottom: ["bottom view", "bottom", "view from below"],
    side: ["left side view", "show this in side view", "side view with thin lines", "make the band thinner and show the side view"],
    back: ["show me the back", "back side view"],
    "front,side": ["front and side view"],
    all: ["all views", "show me more views", "360° view"],
  };
  for (const [views, messages] of Object.entries(asks)) {
    for (const message of messages) assert.equal(viewsAsked(message).join(), views, message);
  }
  const others = [
    "make the band thinner in side view",
    "side view: band is too thick",
    "top view of the ring is too dark",
    "add a top view",
    "remove the side view",
    "make the top and bottom thinner",
    "make the bottom one",
    "sketch of the above image",
    "change the back to gold",
    "i want it back",
    "all right",
    "",
  ];
  for (const message of others) assert.deepEqual(viewsAsked(message), [], message);

  // New designs and types stay what they were.
  assert.deepEqual(detectIntent("show me 3 more designs").kinds, ["explore"]);
  assert.deepEqual(detectIntent("make it a pendant, side view").views, []);
});

test("every tool's follow-up makes that view alone, in the medium it was in", () => {
  const prompt = (instruction, tool) =>
    applyIntentToPrompt({ basePrompt: "KEEP THE COMPOSITION", instruction, intent: detectIntent(instruction), tool });

  const drawn = prompt("give top views", "text_to_sketch");
  assert.match(drawn, /in this one view[\s\S]*TOP: [\s\S]*HAND-DRAWN DESIGN SKETCH/);
  assert.doesNotMatch(drawn, /KEEP THE COMPOSITION|VIEW CHANGE|SIDE: /);
  assert.match(prompt("side view in rose gold", "cleaning"), /SIDE: [\s\S]*METAL CHANGE[\s\S]*studio lighting, the piece/);
  assert.match(prompt("front and back view", "sketch_to_image"), /side by side[\s\S]*FRONT: [\s\S]*BACK: /);
  // A model's photo or a poster keeps its scene and turns the camera.
  assert.match(prompt("side view", "life_style"), /^KEEP THE COMPOSITION[\s\S]*VIEW CHANGE/);

  assert.equal(describeIntent(detectIntent("give top views"), "text_to_sketch"), "Top view");
  assert.equal(describeIntent(detectIntent("front and back view"), "text_to_sketch"), "Front & back views");
});

test("in Chat to Edit it is the turn /view makes: an upload stays a drawing or a photo", () => {
  const view = buildTurn({ instruction: "bottom view", base: image, references: [{ image, role: "inspiration" }], look: "upload" });
  assert.match(view.prompts[0], /BOTTOM: [\s\S]*second image[\s\S]*if the first image is a drawing/);
  assert.deepEqual([view.look, view.images.length], ["same", 2]);

  // Off a sheet of views it is that one alone, while an edit of the sheet reaches all of them.
  const sheet = (instruction) => buildTurn({ instruction, base: image, look: "sketch" }).prompts[0];
  assert.doesNotMatch(sheet("top view"), /every one of them/);
  assert.match(sheet("make the band thinner"), /every one of them/);

  const edit = buildTurn({ instruction: "make the band thinner", base: image, look: "upload" });
  assert.match(edit.prompts[0], /STUDIO FINISH/);
  assert.equal(edit.look, null);
});

test("a first run that ends on one view is made in it; a sheet's list and a remark are left alone", () => {
  for (const brief of ["a gold ring, top view", "gold ring with oval diamond top view", "top view of a gold ring"]) {
    assert.match(firstViewNote(brief), /in this one view[\s\S]*TOP: /, brief);
  }
  for (const brief of ["a ring, front view, side view", "gold ring front and side view", "a halo visible in side view", "follow the top view", "a gold ring", undefined]) {
    assert.equal(firstViewNote(brief), "", brief);
  }
});
