// node --test src/lifestyleScene.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { buildLifestylePrompt, buildLifestyleSetPrompt, buildLifestyleMultiPrompt, buildLifestyleRefinePrompt } = require("./prompts/lifestyle");
const { detectIntent } = require("./prompts/intent");

const pieces = [{ category: "Ring", placement: "on the ring finger" }, { category: "Bracelet", placement: "on the left wrist" }];

test("every kind of run is set in a real place under one light, and keeps the jewellery rules", () => {
  for (const build of [buildLifestylePrompt, buildLifestyleSetPrompt, buildLifestyleMultiPrompt]) {
    const prompt = build({ placement: "around the neck", count: 2, pieces, description: "irises on a plum wall", sceneInstruction: "A hotel bar." });
    assert.match(prompt, /REAL PLACE[^]*One light for everything[^]*Scene: A hotel bar\. If the additional notes describe a setting/);
    assert.match(prompt, /JEWELRY FIDELITY[^]*ONLY TH|JEWELRY FIDELITY[^]*nothing extra/);
    assert.doesNotMatch(prompt, /undefined|\$\{|85mm|Color harmony/);
  }
});

test("a follow-up gets the scene rules only when it changes the background", () => {
  const ask = (instruction) => buildLifestyleRefinePrompt({ instruction, intent: detectIntent(instruction) });
  assert.match(ask("Change background to outdoor garden"), /REAL PLACE/);
  assert.doesNotMatch(ask("make the ring smaller"), /REAL PLACE/);
});

test("each scene the page offers names where its light comes from", () => {
  const page = fs.readFileSync(path.join(__dirname, "../../frontend/lib/lifestyleOptions.ts"), "utf8");
  const block = page.slice(page.indexOf("export const THEMES"), page.indexOf("export function resolveScene"));
  const scenes = [...block.matchAll(/label: \x27([^\x27]+)\x27, value: \x27((?:[^\x27\\]|\\.)+)\x27/g)];
  assert.ok(scenes.length >= 10);
  for (const [, label, value] of scenes) assert.match(value, /side|behind|window|door|lamp/, label);
});
