// node --test src/shape.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");

// Stand-ins for everything outside the app; the requests to OpenRouter are the app's own, caught on their way out.
require("./storage/r2").uploadObject = async () => {};
require("./secrets").decryptSecret = () => "key";
const Tenant = require("./models/tenant");
Tenant.loadProvider = async () => ({ credential: {} });
const tenant = {
  _id: "t",
  routableProviders: () => [{ _id: "p", provider: "openrouter" }],
  recordProviderSuccess() {},
  recordProviderFailure() {},
  save: async () => {},
};
require("./aiRouting").loadTenantOrThrow = async () => tenant;
Object.assign(require("./generationService"), { recordGeneration: async () => ({ outputs: [], conversationId: "c", generationId: "g" }) });
require("./storage/thumbnail").createLivePreview = async () => null;
require("./models/user").findById = async () => ({ _id: "u", name: "Asha" });
require("./models/marketingKit").create = async () => ({ _id: "k" });

const photo = async (width, height) => ({
  mimeType: "image/png",
  base64: (await sharp({ create: { width, height, channels: 3, background: "#a07050" } }).png().toBuffer()).toString("base64"),
});
let asked;
let answer;
global.fetch = async (_, { body }) => {
  asked.push(JSON.parse(body).aspect_ratio);
  return Response.json({ data: [{ b64_json: answer.base64, media_type: "image/png" }] });
};

const { getJobHandler } = require("./jobs/registry");
const { TEXT_TO_SKETCH_JOB, SKETCH_TO_IMAGE_JOB, IMAGE_TO_SKETCH_JOB } = require("./jobs/sketchTools");
const { TEXT_TO_IMAGE_JOB } = require("./jobs/textToImage");
const { LIFESTYLE_JOB } = require("./jobs/lifestyle");
const { CAMPAIGN_KIT_JOB, FESTIVE_POSTER_JOB, CHARM_STORY_JOB, ON_MODEL_JOB } = require("./jobs/marketingKit");
const { CLEANING_JOB } = require("./jobs/cleaning");
const { CHAT_TO_EDIT_JOB } = require("./jobs/chatToEdit");

async function run(type, data) {
  const noop = async () => {};
  asked = [];
  answer = await photo(8, 8);
  await getJobHandler(type)({ job: { userId: "u" }, data, setProgress: noop, withProgress: (_, work) => work({ stepDone: noop }) });
  return [...new Set(asked)];
}

const SHAPES = { "4:5": [80, 100], "9:16": [90, 160], "16:9": [160, 90], "1:1": [100, 100] };
const EDITS = { TEXT_TO_SKETCH_JOB, SKETCH_TO_IMAGE_JOB, IMAGE_TO_SKETCH_JOB, TEXT_TO_IMAGE_JOB, LIFESTYLE_JOB, CAMPAIGN_KIT_JOB, FESTIVE_POSTER_JOB, CHARM_STORY_JOB, ON_MODEL_JOB, CLEANING_JOB, CHAT_TO_EDIT_JOB };

test("in every tool a follow-up keeps the shape of the picture it edits, with every kind of model", async () => {
  for (const [shape, [width, height]] of Object.entries(SHAPES)) {
    const image = await photo(width, height);
    for (const [name, type] of Object.entries(EDITS)) {
      // Each kind of model asks for its shape in its own way; one shape is enough to tell for the others.
      for (const requestedModel of shape === "4:5" ? ["gemini-3-pro-image", "openai/gpt-image-2", "google/gemini-nano-banana-2.1"] : ["gemini-3-pro-image"]) {
        // The reference has another shape, and must not decide it.
        const references = type === CHAT_TO_EDIT_JOB ? [] : [await photo(100, 50)];
        const got = await run(type, { isRefinement: true, requestedModel, refineImage: image, image, references, instruction: "make the band thinner" });
        assert.deepEqual(got, [shape], `${name} ${requestedModel}`);
      }
    }
  }
});

test("the shape picked for a first run is asked for, not only written in the prompt", async () => {
  for (const [aspect, shape] of Object.entries({ portrait: "4:5", story: "9:16", landscape: "16:9", square: "1:1" })) {
    const kit = { sourceImages: [await photo(50, 80), await photo(50, 50)], sourceRoles: ["model", "reference"], options: { aspect, boxStyles: [], poses: [], studioProps: [] } };
    assert.deepEqual(await run(CAMPAIGN_KIT_JOB, kit), [shape], `campaign kit ${aspect}`);
    for (const type of [TEXT_TO_IMAGE_JOB, TEXT_TO_SKETCH_JOB]) assert.deepEqual(await run(type, { prompt: "a gold ring", aspect, count: 2 }), [shape], `${type} ${aspect}`);
  }
});

test("a shape named in the message wins over the picture's own", async () => {
  const image = await photo(160, 90);
  for (const type of [LIFESTYLE_JOB, CLEANING_JOB, CHAT_TO_EDIT_JOB]) {
    const edit = (instruction) => run(type, { isRefinement: true, requestedModel: "gemini-3-pro-image", refineImage: image, image, instruction });
    assert.deepEqual(await edit("resize this 1:1"), ["1:1"]);
    assert.deepEqual(await edit("trim it below 3:9 clock position"), ["16:9"]);
  }
});
