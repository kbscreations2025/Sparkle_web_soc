// node --test src/brief.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Stand-ins for everything outside the app, in place before the jobs load it. Only what the model was told matters here.
let told;
Object.assign(require("./aiRouting"), {
  loadTenantOrThrow: async () => ({ _id: "t" }),
  routeProviderCall: async ({ prompt }) => {
    told.push(prompt);
    return { output: { mimeType: "image/png", base64: "aGk=" }, providerId: "p" };
  },
});
Object.assign(require("./generationService"), { recordGeneration: async () => ({ outputs: [], conversationId: "c", generationId: "g" }) });
require("./storage/thumbnail").createLivePreview = async () => null;
require("./models/user").findById = async () => ({ _id: "u", name: "Asha" });

const { briefNote } = require("./prompts/brief");
const { getJobHandler } = require("./jobs/registry");
const { TEXT_TO_SKETCH_JOB } = require("./jobs/sketchTools");
const { TEXT_TO_IMAGE_JOB } = require("./jobs/textToImage");

async function run(type, data) {
  const noop = async () => {};
  told = [];
  await getJobHandler(type)({ job: { userId: "u" }, data: { count: 1, aspect: "square", ...data }, setProgress: noop, withProgress: (_, work) => work({ stepDone: noop }) });
  return told;
}

/** Two real descriptions, and what their results had lost: the rose gold, the wire wrapping, the cocktail ring's size. */
const RING = "women's cocktail ring, Oval Pink Sapphire, crafted in 18K Rose Gold, modern style";
const PENDANT = "pendant, Wire Wrapped setting, micro pave, set in 18K Rose Gold, modern style, heart pendant , side stone round";

test("in both tools the description has the last word, after the style and the trend", async () => {
  const trendCues = [{ label: "Molten metal", cue: "Liquid, flowing gold." }, { label: "Bezel", cue: "Smooth rims." }];
  for (const type of [TEXT_TO_SKETCH_JOB, TEXT_TO_IMAGE_JOB]) {
    for (const style of type === TEXT_TO_SKETCH_JOB ? ["pencil", "ink", "charcoal", "gouache"] : ["product-studio", "dark-velvet", undefined]) {
      const prompts = await run(type, { prompt: RING, style, count: 2, trendCues });
      assert.equal(prompts.length, 2);
      for (const prompt of prompts) {
        const [before, after] = prompt.split("THE DESCRIPTION DECIDES THE DESIGN");
        assert.match(before, /TRENDING DIRECTION/);
        for (const part of RING.split(", ")) assert.ok(before.includes(part) && after.includes(part), `${style}: ${part}`);
        assert.doesNotMatch(prompt, /\. \.|undefined/);
      }
    }
  }
});

test("its trade terms are explained, each once and by the longest name", () => {
  const ring = briefNote(RING);
  assert.match(ring, /1\. women's cocktail ring \(a big, bold ring/);
  assert.match(ring, /3\. crafted in 18K Rose Gold \(a warm pink-copper metal\)/);
  assert.match(briefNote(PENDANT), /Wire Wrapped setting \(round metal wire wound and coiled[^)]*\)\n3\. micro pave \(very tiny diamonds[^)]*\)\n/);
  assert.match(briefNote("half bezel, 6 prong setting"), /half bezel \([^;)]*the other two open\)\n2\. 6 prong setting \(exactly 6 claws/);
  assert.match(briefNote("eternity ring (3 rows), Pavé"), /exactly 3 rows.*\n2\. Pavé \(the surface covered/);
  assert.match(briefNote("three-prong head, emerald cut diamond"), /exactly 3 claws[^]*a shape, not a green stone/);
  // Everyday words, and sizes with a point in them.
  for (const plain of ["a radiant sunburst", "layered petals", "basket weave band", "an emerald", "each 1.8mm wide"]) assert.match(briefNote(plain), new RegExp(`1\\. ${plain}\\n`), plain);
});

test("everything the builder can pick as a setting or an accent is explained", () => {
  const builder = fs.readFileSync(path.join(__dirname, "../../frontend/lib/jewelryConfigurator.ts"), "utf8");
  const plain = ["None", "Black Diamond Accents", "Matching Accents"];
  for (const list of ["SETTING_STYLE_BY_TYPE", "ACCENT_STYLE_BY_TYPE"]) {
    const block = builder.slice(builder.indexOf(`const ${list}`), builder.indexOf("};", builder.indexOf(`const ${list}`)));
    const options = [...new Set([...block.matchAll(/\[([^\]]+)\]/g)].flatMap(([, row]) => [...row.matchAll(/"([^"]+)"/g)].map(([, option]) => option)))];
    assert.ok(options.length > 8, list);
    for (const option of options.filter((name) => !plain.includes(name))) {
      // As the builder writes it: "bar-set stones", "bezel setting", "micro pave".
      const phrase = list.startsWith("ACCENT") ? option.toLowerCase() : / set$/i.test(option) ? `${option.slice(0, -4).toLowerCase()}-set stones` : `${option.toLowerCase()} setting`;
      assert.match(briefNote(phrase), /1\. .+ \(.+\)\n/, phrase);
    }
  }
});

test("a sketch shows the colours it is told, and its loose hand never loosens the design", () => {
  const pencil = briefNote(RING, { drawn: true });
  assert.match(pencil, /never to the design: stones and motifs that match/);
  assert.match(pencil, /light tint/);
  assert.doesNotMatch(briefNote(RING, { drawn: true, coloured: true }), /light tint/);
  assert.doesNotMatch(briefNote(`${RING}, black and white`, { drawn: true }), /light tint/);
  assert.doesNotMatch(briefNote(RING), /light tint|the hand that draws/);
});

test("nothing typed adds nothing, and a very long description isn't listed twice", async () => {
  assert.equal(briefNote(""), "");
  const [photoOnly] = await run(TEXT_TO_IMAGE_JOB, { prompt: "", sourceImages: [{ mimeType: "image/png", base64: "aGk=" }] });
  assert.doesNotMatch(photoOnly, /THE DESCRIPTION DECIDES/);
  const long = briefNote(Array.from({ length: 30 }, (_, n) => `detail ${n}`).join(", ") + ", milgrain edge");
  assert.match(long, /sentence by sentence\. Its terms mean:\n1\. milgrain edge/);
  assert.doesNotMatch(long, /detail 3/);
});

test("sentences are taken whole, and the piece they already have isn't explained as the one they want", () => {
  const several = briefNote("Create diamond bands. Explore arrangements, sizes and proportions, each with a bold, diamond-intensive look.\n- Pear, marquise and emerald-cut versions");
  assert.match(several, /1\. Create diamond bands\n2\. Explore arrangements, sizes and proportions, each[^\n]*\n3\. Pear, marquise and emerald-cut versions \(/);
  assert.match(several, /each is a separate, complete piece/);
  const matching = briefNote("Generate matching 5-stone ring design for the attached 3-stone ring design.");
  assert.doesNotMatch(matching, /three stones in a row/);
  assert.match(briefNote("a three-stone ring"), /three stones in a row/);
});
