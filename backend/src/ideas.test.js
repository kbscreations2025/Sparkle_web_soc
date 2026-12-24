// node --test src/ideas.test.js
const test = require("node:test");
const assert = require("node:assert/strict");

const { detectIntent, viewsAsked, firstViewNote, TOOL_PROFILES } = require("./prompts/intent");
// The page's own list. Node drops the types; the file imports nothing else.
const { chatIdeas, descriptionIdeas, SKETCH_NOTE_IDEAS, ideaRows } = require("../../frontend/lib/ideas.ts");

const texts = (ideas) => ideas.flatMap(({ text, also = [] }) => [text, ...also]);
const everything = ({ groups }) => texts(groups.flatMap((group) => group.ideas));
const labels = (value, ideas, open = null) => ideaRows(value, ideas, open).rows.map((row) => row.label);

test("every idea offered in a chat is read by the server as what its group says", () => {
  const kinds = {
    Views: "view",
    Metal: "metal",
    Stones: "stone",
    Finish: "finish",
    "New designs": "explore",
    "Another type": "type_change",
    Background: "background",
    "Closer or turned": "view",
  };
  for (const [tool, { designTool, medium }] of Object.entries(TOOL_PROFILES)) {
    const { groups } = chatIdeas(tool);
    for (const { name, ideas } of groups) {
      for (const text of texts(ideas)) assert.ok(detectIntent(text).kinds.includes(kinds[name]), `${tool}: ${text}`);
    }
    // A real piece is never redesigned, and a scene can't hold several sides.
    assert.equal(groups.some(({ name }) => name === "New designs"), designTool, tool);
    assert.equal(everything({ groups }).includes("all views"), medium !== "scene", tool);
  }
});

test("views on one line give the same picture, and each works at the end of a description", () => {
  const [views] = chatIdeas("text_to_sketch").groups;
  for (const { text, also = [] } of views.ideas) {
    assert.notEqual(viewsAsked(text).length, 0, text);
    for (const other of also) assert.deepEqual(viewsAsked(other), viewsAsked(text), other);
  }
  for (const text of texts(SKETCH_NOTE_IDEAS.groups[0].ideas)) assert.notEqual(firstViewNote(`a gold ring, ${text}`), "", text);
});

test("the list narrows as someone types, finishes their words, and never gets in the way of the rest", () => {
  const ideas = chatIdeas("text_to_sketch", ["Sharpen the linework"]);
  assert.deepEqual(labels("", ideas).slice(0, 3), ["Quick changes", "Views", "Metal"]);
  assert.deepEqual(labels("", ideas, "Metal").slice(0, 2), ["Metal", "In yellow gold"]);
  assert.deepEqual(labels("bird", ideas), ["Bird's eye view"]);
  assert.deepEqual(labels("vie", descriptionIdeas("vie", false)).slice(0, 3), ["Top view", "Bottom view", "Front view"]);
  assert.equal(labels("vie", descriptionIdeas("vie", false)).length, 8);
  assert.equal(ideaRows("make the band thinner, top v", ideas, null).rows[0].text, "make the band thinner, top view ");
  for (const typed of ["make the ba", "make the band thinner", "add a flower ", "/view", "?"]) assert.deepEqual(labels(typed, ideas), [], typed);
});

test("a description is offered only what it doesn't say yet", () => {
  const next = (said, photo = false) => descriptionIdeas(said, photo).next?.ideas[0].text;
  assert.equal(next(""), "a gold ring with an oval diamond");
  assert.equal(next("a ring"), "in yellow gold");
  assert.equal(next("Ring, 18K Yellow Gold"), "with an oval diamond");
  assert.equal(next("a gold ring with rubies"), "matte finish");
  assert.equal(next("a gold ring with rubies, matte finish"), "top view");
  assert.equal(next("a gold ring with rubies, matte finish, top view"), undefined);
  // With a photo the piece is there already: changes to it, not a step at a time.
  assert.equal(next("", true), undefined);
  assert.ok(everything(descriptionIdeas("", true)).includes("make it a pendant"));

  const line = (value) => ideaRows(value, descriptionIdeas(value, false), null).rows[0].text;
  assert.equal(line("a ring"), "a ring in yellow gold ");
  assert.equal(line("a gold ring with rubies"), "a gold ring with rubies, matte finish ");
});
