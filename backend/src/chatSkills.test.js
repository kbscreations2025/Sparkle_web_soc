// node --test src/chatSkills.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const Conversation = require("./models/conversation");
const Generation = require("./models/generation");
const AuditLog = require("./models/auditLog");
const { recordGeneration } = require("./generationService");
const { lookAfter, readView } = require("./prompts/chatToEdit");
const { buildImageToSketchPrompt } = require("./prompts/sketch");
const { backgroundFromWords } = require("./prompts/productBackground");
const { readChatTurn } = require("./routes/queueGeneration");
const { buildTurn } = require("./jobs/chatToEdit");

const image = { mimeType: "image/png", base64: "eA==" };
const turn = (extra) => buildTurn({ instruction: "make the band thinner", base: image, followUp: true, ...extra });

test("only a run typed in the chat is a chat turn, and it knows what its picture must stay", () => {
  assert.equal(readChatTurn({}, "cleaning", {}), null);
  assert.equal(readChatTurn({ chatMessage: "  " }, "cleaning", {}), null);
  assert.deepEqual(readChatTurn({ chatMessage: " /clean " }, "cleaning", {}), { message: "/clean", look: null });
  assert.equal(readChatTurn({ chatMessage: "/sketch" }, "image_to_sketch", {}).look, "sketch");
  assert.equal(lookAfter("sketch_to_image"), null);
  assert.equal(lookAfter("product_background", { kind: "theme" }), "background");
  assert.equal(lookAfter("product_background", { kind: "color" }), "background");
  assert.equal(lookAfter("product_background", { kind: "white" }), null);
  assert.equal(lookAfter("product_background", { kind: "transparent" }), "transparent");
});

test("a skill's run is saved in the chat as it was typed; the tool's own page is saved as before", async (t) => {
  const started = t.mock.method(Conversation, "create", async () => ({ _id: new mongoose.Types.ObjectId(), save: async () => {} }));
  t.mock.method(Generation, "countDocuments", async () => 0);
  const saved = t.mock.method(Generation, "create", async () => {});
  t.mock.method(AuditLog, "create", async () => {});
  const id = new mongoose.Types.ObjectId();
  const run = {
    tenant: { _id: id },
    user: { _id: id, name: "Asha" },
    tool: "image_to_sketch",
    model: "m",
    prompt: "the long prompt",
    userPrompt: "the tool's own words",
    inputImages: [],
    outputImages: [],
  };

  const result = await recordGeneration({ ...run, chatTurn: { message: "/sketch in ink", look: "sketch" } });
  assert.equal(result.look, "sketch");
  assert.equal(started.mock.calls[0].arguments[0].tool, "chat_to_edit");
  assert.equal(started.mock.calls[0].arguments[0].title, "/sketch in ink");
  const row = saved.mock.calls[0].arguments[0];
  assert.equal(row.tool, "chat_to_edit");
  assert.equal(row.request.userPrompt, "/sketch in ink");
  assert.equal(row.request.params.look, "sketch");

  await recordGeneration(run);
  const own = saved.mock.calls[1].arguments[0];
  assert.equal(own.tool, "image_to_sketch");
  assert.equal(own.request.userPrompt, "the tool's own words");
  assert.ok(!("look" in own.request.params));
});

test("a follow-up keeps a chosen background, and every other turn still gets the studio finish", () => {
  const plain = turn();
  assert.match(plain.prompts[0], /STUDIO FINISH/);
  assert.equal(plain.images.length, 2); // the photo and the gold swatch

  const scene = turn({ look: "background" });
  assert.doesNotMatch(scene.prompts[0], /STUDIO FINISH/);
  assert.match(scene.prompts[0], /KEEP THE BACKGROUND/);
  assert.equal(scene.images.length, 1);
  assert.equal(scene.look, "background");

  const stone = turn({ look: "background", references: [{ image, role: "stone" }] });
  assert.doesNotMatch(stone.prompts[0], /STUDIO FINISH/);
  assert.match(stone.prompts[0], /KEEP THE BACKGROUND/);
});

test("a follow-up on a sketch stays a sketch, new designs included", () => {
  const edit = turn({ look: "sketch" });
  assert.match(edit.prompts[0], /hand-drawn/i);
  assert.doesNotMatch(edit.prompts[0], /STUDIO FINISH|same photorealistic/);

  const designs = turn({ look: "sketch", instruction: "show me 3 more designs", count: 3 });
  assert.equal(designs.prompts.length, 3);
  for (const prompt of designs.prompts) assert.match(prompt, /HAND-DRAWN DESIGN SKETCH/);
});

test("putting the piece on a person gives that photo back, whatever the piece was drawn on", () => {
  const worn = turn({ look: "sketch", references: [{ image, role: "scene" }] });
  assert.equal(worn.look, null);
  assert.match(worn.prompts[0], /STUDIO FINISH FOR THE JEWELLERY/);
});

test("/view shows the same piece from another side, and a sketch stays a sketch", () => {
  const view = (side, words, extra) => turn({ view: readView({ side, words }), ...extra });

  const drawn = view("side", "", { look: "sketch" });
  assert.equal(drawn.prompts.length, 1);
  assert.match(drawn.prompts[0], /in this one view[\s\S]*SIDE: [\s\S]*STAY HAND-DRAWN/);
  assert.doesNotMatch(drawn.prompts[0], /PERSPECTIVE|STUDIO FINISH/);
  assert.deepEqual([drawn.images.length, drawn.look, drawn.colourAnchor], [1, "sketch", null]);

  // An upload may be either, so its prompt covers both and the next edit keeps whichever it was.
  const upload = view(undefined, "", { look: "upload", followUp: false });
  assert.match(upload.prompts[0], /two rows of two[\s\S]*TOP: [\s\S]*if the first image is a drawing/);
  assert.doesNotMatch(upload.prompts[0], /STUDIO FINISH/);
  assert.equal(upload.look, "same");
  const next = turn({ look: "same" });
  assert.match(next.prompts[0], /if the first image is a drawing/);
  assert.doesNotMatch(next.prompts[0], /STUDIO FINISH|this photograph|photorealistic/);

  const photo = view("top", "in rose gold");
  assert.match(photo.prompts[0], /TOP: [\s\S]*"in rose gold"[\s\S]*STUDIO FINISH/);
  assert.equal(photo.images.length, 2); // the photo and the gold swatch
});

test("a view is one picture, whatever its words say", async (t) => {
  assert.equal(readView(undefined), null);
  assert.deepEqual(readView({}), { views: ["all"], words: "" });
  assert.deepEqual(readView({ side: "constructor", words: " from below " }), { views: ["bottom"], words: "from below" });
  assert.deepEqual(readView({ side: "front", words: "and back" }).views, ["front", "back"]);
  assert.deepEqual(readView({ words: "the clasp up close" }).views, []);

  // What the route would queue, without queueing it: stubbed before the route is loaded.
  t.mock.method(require("./routes/queueGeneration"), "queueGeneration", (req, res, run) => run);
  const send = require("./routes/chatToEdit").stack.find((layer) => layer.route?.path === "/").route.stack.at(-1).handle;
  const view = { side: "all", words: "3 more designs" };
  const body = { image: "data:image/png;base64,eA==", instruction: "/view-all 3 more designs", look: "sketch", view };
  const { request, payload } = await send({ body, dbUser: {} }, {});
  assert.deepEqual([request.count, payload.count, payload.look], [1, 1, "sketch"]);
  assert.deepEqual(payload.view, { views: ["all"], words: view.words });
});

test("the words after /background pick a plain background, a preset or a scene of their own", () => {
  assert.deepEqual(backgroundFromWords(" White "), { kind: "white" });
  assert.deepEqual(backgroundFromWords("transparent"), { kind: "transparent" });
  assert.deepEqual(backgroundFromWords("#f5e6d3"), { kind: "color", hex: "#f5e6d3" });
  assert.deepEqual(backgroundFromWords("Marble"), { kind: "theme", theme: "marble", prompt: "" });
  assert.deepEqual(backgroundFromWords("slate"), { kind: "theme", theme: "stone", prompt: "" });
  assert.deepEqual(backgroundFromWords("white marble with roses"), { kind: "theme", theme: "custom", prompt: "white marble with roses" });
  assert.deepEqual(backgroundFromWords(undefined), { kind: "theme", theme: "custom", prompt: "" });
});

test("words after /sketch reach the prompt, and without any it is the page's prompt unchanged", () => {
  assert.match(buildImageToSketchPrompt({ style: "ink", notes: "thin lines, front view" }), /thin lines, front view$/);
  assert.equal(buildImageToSketchPrompt({ style: "ink", notes: "" }), buildImageToSketchPrompt({ style: "ink" }));
});
