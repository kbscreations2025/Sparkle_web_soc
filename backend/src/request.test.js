// node --test src/request.test.js
const test = require("node:test");
const assert = require("node:assert/strict");

// Stand-ins for everything outside the app, in place before the jobs load it. The model's answer doesn't matter here, only what it was told.
let told;
Object.assign(require("./aiRouting"), {
  loadTenantOrThrow: async () => ({ _id: "t" }),
  routeProviderCall: async ({ prompt }) => {
    told = prompt;
    return { output: { mimeType: "image/png", base64: "aGk=" }, providerId: "p" };
  },
});
Object.assign(require("./generationService"), { recordGeneration: async () => ({ outputs: [], conversationId: "c", generationId: "g" }) });
require("./storage/thumbnail").createLivePreview = async () => null;
require("./models/user").findById = async () => ({ _id: "u", name: "Asha" });

const { requestNote } = require("./prompts/request");
const { getJobHandler } = require("./jobs/registry");
const { TEXT_TO_SKETCH_JOB, SKETCH_TO_IMAGE_JOB, IMAGE_TO_SKETCH_JOB } = require("./jobs/sketchTools");
const { TEXT_TO_IMAGE_JOB } = require("./jobs/textToImage");
const { LIFESTYLE_JOB } = require("./jobs/lifestyle");
const { CAMPAIGN_KIT_JOB, FESTIVE_POSTER_JOB, CHARM_STORY_JOB, ON_MODEL_JOB } = require("./jobs/marketingKit");
const { CLEANING_JOB } = require("./jobs/cleaning");
const { CHAT_TO_EDIT_JOB } = require("./jobs/chatToEdit");

const image = { mimeType: "image/png", base64: "aGk=" };
async function run(type, data) {
  const noop = async () => {};
  told = null;
  await getJobHandler(type)({ job: { userId: "u" }, data, setProgress: noop, withProgress: (_, work) => work({ stepDone: noop }) });
  return told;
}

/** What one jeweller typed, eight times over, before giving up. */
const HOOPS =
  "The widths of the tubes for attached hoops aren't correct, match the widths of the tubes of each hoop with the green marked lines which are the correct widths of the respective hoops - 1.3mm, 1.5mm, 1.8mm, 2.0mm, 2.5mm, 3.0mm, 3.5mm, 4.0mm, 4.5mm and 5.0mm.";

test("in every tool's follow-up the request has the last word, over what the prompt says to keep", async () => {
  const change = { isRefinement: true, refineImage: image, references: [image], instruction: HOOPS };
  const tools = { TEXT_TO_SKETCH_JOB, SKETCH_TO_IMAGE_JOB, IMAGE_TO_SKETCH_JOB, TEXT_TO_IMAGE_JOB, LIFESTYLE_JOB, CAMPAIGN_KIT_JOB, FESTIVE_POSTER_JOB, CHARM_STORY_JOB, ON_MODEL_JOB };
  const prompts = Object.entries(tools).map(([name, type]) => [name, () => run(type, change)]);
  prompts.push(["CLEANING_JOB", () => run(CLEANING_JOB, { ...change, image })]);
  prompts.push(["CHAT_TO_EDIT_JOB", () => run(CHAT_TO_EDIT_JOB, { image, instruction: HOOPS, references: [{ image, role: "inspiration" }] })]);
  for (const [name, ask] of prompts) {
    const prompt = await ask();
    const [before, after] = prompt.split("THE REQUEST COMES FIRST");
    assert.ok(before.includes(HOOPS) && after, name);
    assert.doesNotMatch(after, /Only apply|PRESERVE|keep the same/i, name);
    assert.match(after, /MARKS:.*SIZES: the request gives 10/s, name);
    assert.doesNotMatch(prompt, /inspiration|all structural details/i, name);
  }
});

test("marks drawn on a picture are said to be instructions, whatever the message says", async () => {
  const change = { isRefinement: true, refineImage: image, instruction: "make this thinner" };
  assert.match(await run(SKETCH_TO_IMAGE_JOB, { ...change, annotated: true }), /MARKS:/);
  assert.match(await run(CLEANING_JOB, { ...change, image, annotated: true }), /MARKS:/);
  assert.match(await run(CHAT_TO_EDIT_JOB, { image, instruction: "make this thinner", references: [{ image, role: "marks" }] }), /MARKS:/);
  assert.doesNotMatch(await run(SKETCH_TO_IMAGE_JOB, change), /MARKS:/);

  const reads = (text) => requestNote(text, { pictures: true }).includes("MARKS:");
  for (const text of ["match the green marked lines", "where I circled", "as the arrow shows", "follow the red lines"]) assert.ok(reads(text), text);
  for (const text of ["remove the hallmarks", "add a red line on the enamel", "three lines of diamonds"]) assert.ok(!reads(text), text);
});

test("sizes are told as proportions, on a first run too", async () => {
  const first = await run(SKETCH_TO_IMAGE_JOB, { sourceImages: [image], description: HOOPS, count: 1 });
  assert.match(first, /1\.3 mm, the smallest; 1\.5 mm, 1\.2 times.*; 5 mm, 3\.8 times the smallest/s);
  assert.doesNotMatch(first, /THE REQUEST COMES FIRST/);

  assert.match(requestNote("a 2mm band with an 8mm stone"), /2 mm, the smallest; 8 mm, 4 times the smallest/);
  assert.match(requestNote("bands of 2, 3 and 4 mm"), /gives 3, in this order: 2 mm.*4 mm, 2 times/s);
  for (const text of ["make the band 2mm", "ring size 7, 2mm band", "18k, 1.5ct", "make it bigger"]) assert.equal(requestNote(text), "", text);
});

test("what a message says to keep is never read as the change", () => {
  const { detectIntent, applyIntentToPrompt } = require("./prompts/intent");
  const kinds = (text) => detectIntent(text).kinds;
  for (const text of ["maintain metal yellow gold", "don't change the diamonds, close the hole", "yellow gold also keep same", "preserve the diamond shape in the halo"]) {
    assert.deepEqual(kinds(text), [], text);
  }
  assert.deepEqual(detectIntent("keep the design but make it rose gold").metals, ["rose_gold"]);
  assert.equal(detectIntent("keep the design as it is and just replace the diamonds with rubies").gem, "rubies");
  assert.equal(detectIntent("keep the band, centre stone to 1.5ct").carat, "1.5ct");

  // One jeweller asked ten times, and was told "change to diamond" and "recolour ALL metal parts".
  const text = "do selected areas diamond in to metal but kept diamond sharp shape. Don't change setting and background white,maintain metal yellow gold";
  const prompt = applyIntentToPrompt({ basePrompt: "EDIT", instruction: text, intent: detectIntent(text), tool: "chat_to_edit" });
  assert.match(prompt, /STONES INTO METAL/);
  assert.doesNotMatch(prompt, /STONE CHANGE|METAL CHANGE/);
  for (const plain of ["change the diamonds to rubies", "set the diamonds in gold", "change the diamonds to gold prongs"]) assert.ok(!detectIntent(plain).intoMetal, plain);
  assert.match(requestNote("close the hole in selected area", { pictures: true }), /MARKS:/);
});
