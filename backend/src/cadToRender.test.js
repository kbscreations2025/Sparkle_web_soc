// node --test src/cadToRender.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { CAD_CATEGORIES, buildCadViewPrompt } = require("./prompts/cadToRender");
const { settleCount } = require("./services/cadDetails");
const { finishExactly } = require("./jobs/cadToRender");

const kinds = Object.entries(CAD_CATEGORIES);

test("every view has one prompt of its own that keeps the design and rules out star sparkles", () => {
  const prompts = kinds.flatMap(([category, { piece, views }]) =>
    views.map(({ id, camera }) => {
      const prompt = buildCadViewPrompt({ category, viewId: id });
      assert.ok(camera && prompt.includes(camera) && prompt.includes(`ONE ${piece}`), id);
      assert.match(prompt, /No star-shaped sparkles[\s\S]*#FFFFFF[\s\S]*contact shadow/);
      assert.doesNotMatch(prompt, /undefined|NOTES/);
      return prompt;
    })
  );
  assert.equal(new Set(prompts).size, prompts.length);
  assert.match(buildCadViewPrompt({ category: "ring", viewId: "ring-front", notes: "white gold" }), /NOTES.*: white gold$/);
  assert.match(buildCadViewPrompt({ category: "ring", viewId: "ring-front", details: "Halo: 16 round stones" }), /EXACT DETAILS[^\n]*\nHalo: 16 round stones/);
  assert.match(buildCadViewPrompt({ category: "bridal", viewId: "bridal-upright" }), /ONLY the engagement ring/);
});

test("a count is what most readings say, and only sure when all agree", () => {
  assert.deepEqual(settleCount([10, 12, 12]), { count: 12, sure: false });
  assert.deepEqual(settleCount([16, 16, 16]), { count: 16, sure: true });
  assert.deepEqual(settleCount([10, 13, 12]), { count: 12, sure: false });
});

test("a photo that breaks the list is made again once, and the better one kept", async () => {
  const run = async (...answers) => {
    const shot = { viewId: "ring-front" };
    const asked = [];
    const call = async () => {
      const wrong = answers.shift();
      if (wrong === null) throw new Error("away");
      return { wrong };
    };
    const regenerate = async (added) => (asked.push(added), "second");
    return { kept: await finishExactly({ output: "first", shot, regenerate, details: "Halo: 16", call }), asked, wrong: shot.wrong };
  };
  assert.deepEqual(await run([]), { kept: "first", asked: [], wrong: undefined });
  assert.deepEqual(await run(null), { kept: "first", asked: [], wrong: undefined });
  const fixed = await run(["Halo has 13"], []);
  assert.deepEqual([fixed.kept, fixed.wrong, fixed.asked.length], ["second", [], 1]);
  assert.match(fixed.asked[0], /Halo has 13/);
  const noBetter = await run(["Halo has 13"], ["Halo has 14"]);
  assert.deepEqual([noBetter.kept, noBetter.wrong], ["first", ["Halo has 13"]]);
});

test("the page offers exactly the views the server knows", () => {
  const page = fs.readFileSync(path.join(__dirname, "../../frontend/app/(dashboard)/cad-to-render/page.tsx"), "utf8");
  const offered = [...page.matchAll(/\{ id: "([\w-]+)", label: "([^"]+)", hint:/g)].map(([, id, label]) => `${id}|${label}`);
  assert.deepEqual(offered.sort(), kinds.flatMap(([, { views }]) => views.map(({ id, label }) => `${id}|${label}`)).sort());
});

test("the check knows the view and the jeweller's notes, so neither is counted as a mistake", async () => {
  let asked;
  const call = async ({ prompt }) => ((asked = prompt), { wrong: [] });
  const upright = CAD_CATEGORIES.bridal.views.find(({ id }) => id === "bridal-upright");
  await finishExactly({ output: "photo", shot: { viewId: upright.id, camera: upright.camera }, details: "Wedding band: 9 round stones", notes: "six prongs", call });
  assert.match(asked, /ONLY the engagement ring[^]*view leaves out is not wrong[^]*wins over the list: six prongs/);
});
