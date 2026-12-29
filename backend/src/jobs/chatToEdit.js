const { buildReferenceNote, SCALE_NOTE, ANATOMY_NOTE } = require("../prompts");
const {
  buildChatEditPrompt,
  hasRoleTask,
  buildRolePrompt,
  isWornTurn,
  orderImages,
  describeRoles,
  studioFinish,
  goldSwatchNote,
  KEEP_LOOK,
  EVERY_VIEW,
} = require("../prompts/chatToEdit");
const { buildImageToSketchRefinePrompt } = require("../prompts/sketch");
const { loadGoldSwatch } = require("../services/goldSwatch");
const { detectIntent, intentForTool, refineCountFor, applyIntentToPrompt, describeIntent, buildViewPrompt } = require("../prompts/intent");
const { requestNote, askedShape } = require("../prompts/request");
const { matchColour } = require("../services/colorMatch");
const { resolveProviderModel, routeProviderCall } = require("../aiRouting");
const { recordGeneration } = require("../generationService");
const { createLivePreview } = require("../storage/thumbnail");
const { registerJobHandler } = require("./registry");
const { loadJobActor } = require("./actor");
const { toResult, historyPrompt } = require("./generationRunner");

const CHAT_TO_EDIT_JOB = "chatToEdit.generate";
const TOOL = "chat_to_edit";

/**
 * One Chat to Edit turn, run off the request that asked for it — the same
 * work the route used to do while the browser waited: build the turn's
 * prompt(s), call the model, pull each result's colour back where that won't
 * undo the request, and record it. Running here instead puts the turn in the
 * queue rail with a progress bar and a live preview, and lets it outlive a
 * reload or a closed tab.
 *
 * `data` is the BullMQ payload, images already parsed as `{ mimeType, base64 }`:
 *   · `image`       the photo or result this turn edits
 *   · `references`  attachments, each `{ image, role }` (role already resolved)
 *   · `intent`, `count`, `intentLabel`  what the route read the turn as, for
 *                   a turn with no attachment job (see prompts/intent.js)
 */
/**
 * One turn's prompts and the images they are sent with, and the pictures each
 * result's colours are kept to (services/colorMatch.js). Shared with
 * scripts/benchChatToEdit.js, so a bench run sends exactly what the app sends.
 *
 *   · `base`        the photo or result this turn edits
 *   · `references`  attachments, each `{ image, role }` (role already resolved)
 *   · `intent`, `count`, `intentLabel`  what the route read the turn as
 *   · `look`        what a skill made of the base ("sketch", "background"),
 *                   which the edit keeps in place of the finish below, or
 *                   "upload" for a picture this chat didn't make
 *   · `view`        set for a /view: what it asks to see (readView)
 *
 * Every other prompt ends with the studio finish (prompts/chatToEdit.js
 * studioFinish), and the gold swatch rides after every photograph: whatever
 * the edit, the result comes back as a finished product shot — white
 * background, clean polished metal in one set of tones, brilliant stones —
 * the standard Image Cleaning's studio retouch sets.
 */
function buildTurn({ instruction, base, references = [], intent: givenIntent, count: givenCount, intentLabel: givenLabel, look: baseLook = null, view: givenView = null }) {
  const parsedReferences = references.map((entry) => entry.image);
  const roles = references.map((entry) => entry.role);
  // Read in the route, before pricing, and here only for a job queued without it.
  const intent = intentForTool(givenIntent ?? detectIntent(instruction), TOOL);
  // "top view" in plain words is the turn /view-top is.
  const view = givenView ?? (intent.views?.length && !hasRoleTask(roles) ? { views: intent.views, words: instruction } : null);
  // An upload may be a drawing or a photo: another view of it stays whichever it is, any other edit finishes it as a photo.
  const asLook = view && baseLook === "upload" ? "same" : baseLook;
  // Once it is worn, the photo is the person's, whatever the piece was shown on before.
  const look = KEEP_LOOK[asLook] && !isWornTurn(roles) ? asLook : null;

  let prompts;
  let images;
  let intentLabel = givenLabel ?? null;
  /** The picture each result keeps the colours of: the one it edits. */
  let colourAnchors = [base];

  if (view) {
    prompts = [buildViewPrompt(view) + buildReferenceNote(parsedReferences.length)];
    images = [base, ...parsedReferences];
  } else if (hasRoleTask(roles)) {
    /*
     * An attachment with a job — a piece to put in, a stone to set, a
     * texture, a person to wear it (see prompts/chatToEdit.js). One image:
     * these are precise edits, not a spread of options.
     */
    const { order, colourAnchor: anchor } = orderImages(roles);
    images = order.map((slot) => (slot.role === "base" ? base : parsedReferences[slot.ref]));
    prompts = [buildRolePrompt({ instruction, roles, finish: !look })];
    intentLabel ??= describeRoles(roles);
    // Put on a person, the photo is theirs: the scene, or whichever of the
    // pictures shows them.
    if (anchor.ref !== null) colourAnchors = [parsedReferences[anchor.ref]];
    else if (roles.includes("wear")) colourAnchors = images;
  } else {
    /*
     * "More designs" makes several images, each told to differ; "make it a
     * pendant" or "in rose gold" reshape the prompt.
     */
    const count = Math.max(1, Number(givenCount) || refineCountFor(intent, TOOL));
    const drawn = look === "sketch";
    const basePrompt = drawn
      ? buildImageToSketchRefinePrompt({ instruction, referenceCount: parsedReferences.length })
      : buildChatEditPrompt(instruction, parsedReferences.length, { finish: !look });
    prompts = Array.from({ length: count }, (_, index) =>
      applyIntentToPrompt({
        basePrompt,
        instruction,
        intent,
        // Its profile is what tells a new design to be drawn rather than photographed.
        tool: drawn ? "image_to_sketch" : TOOL,
        referenceNote: [buildReferenceNote(parsedReferences.length).trim(), SCALE_NOTE, ANATOMY_NOTE].filter(Boolean).join(" "),
        variationIndex: index,
        variationTotal: count,
      })
    );
    images = [base, ...parsedReferences];
    intentLabel ??= describeIntent(intent, TOOL, count);
  }

  /*
   * The finish closes every prompt — after the intent blocks, which a
   * redesign or a "more designs" turn puts in place of the edit prompt
   * altogether — so no kind of turn comes back without it. The swatch goes
   * last, so no prompt's "image 2" or "image 3" moves. A picture with a look
   * of its own closes with that instead, and needs no swatch.
   */
  const closing = look
    ? KEEP_LOOK[look] + (view ? "" : ` ${EVERY_VIEW}`)
    : `${studioFinish({ worn: isWornTurn(roles) })}\n${goldSwatchNote(images.length + 1)}`;
  prompts = prompts.map((prompt) => `${prompt}\n\n${closing}`);
  if (!look) images = [...images, loadGoldSwatch()];

  // A view has a prompt of its own, made of what was asked.
  if (!view) prompts = prompts.map((prompt) => prompt + requestNote(instruction, { edit: true, marked: roles.includes("marks") }));

  return { prompts, images, colourAnchors, intentLabel, look };
}

async function runChatToEditJob({ job, data, setProgress, withProgress }) {
  const { dbUser, tenant } = await loadJobActor(job);
  const { provider, model, quality, modelLabel } = resolveProviderModel(data.requestedModel, data.requestedQuality);

  const instruction = String(data.instruction || "").trim();
  const base = data.image;
  const references = data.references ?? [];
  const parsedReferences = references.map((entry) => entry.image);
  const roles = references.map((entry) => entry.role);

  const { prompts, images, colourAnchors, intentLabel, look } = buildTurn({
    instruction,
    base,
    references,
    intent: data.intent,
    count: data.count,
    intentLabel: data.intentLabel,
    look: data.look,
    view: data.view,
  });

  const settled = await withProgress({ from: 20, to: 85, phase: "generating", steps: prompts.length }, ({ stepDone }) =>
    Promise.allSettled(
      prompts.map(async (prompt) => {
        const result = await routeProviderCall({
          tenant,
          provider,
          modelId: model,
          prompt,
          quality,
          aspectRatio: askedShape(instruction),
          keepShape: true,
          images: images.map(({ mimeType, base64 }) => ({ mimeType, base64 })),
        });
        const output = await matchColour(result.output, colourAnchors, instruction);
        // Shown while the result is stored, so the wait ends when the model answers.
        const preview = await createLivePreview(Buffer.from(output.base64, "base64"));
        await stepDone(preview?.dataUrl ?? null);
        return { ...result, output };
      })
    )
  );

  const successes = settled.filter((entry) => entry.status === "fulfilled").map((entry) => entry.value);
  if (successes.length === 0) {
    throw settled.find((entry) => entry.status === "rejected")?.reason ?? new Error("The model returned no image");
  }

  await setProgress(88, "saving");

  const saved = await recordGeneration({
    tenant,
    user: dbUser,
    tool: TOOL,
    conversationId: data.conversationId,
    parentGenerationId: data.parentGenerationId,
    model,
    modelLabel,
    quality,
    prompt: historyPrompt(prompts),
    // Shown in the UI and History, kept apart from `prompt` so the anatomy and
    // scale boilerplate never leaks into what the user sees.
    chatTurn: { message: data.displayPrompt?.trim() || instruction, look },
    inputImages: [
      // A base image on a follow-up turn is a prior result being edited
      // again, not a fresh upload — the role records which happened.
      { image: base, role: data.parentGenerationId ? "edited" : "uploaded" },
      ...parsedReferences.map((ref) => ({ image: ref, role: "reference" })),
    ],
    outputImages: successes.map((entry) => ({ image: entry.output, role: "generated" })),
    // What each reference was used as — "stone", "texture", "scene"… — in the
    // same order as the references above.
    params: references.length ? { referenceRoles: roles } : undefined,
    providerId: successes[0].providerId,
    provider,
  });

  return {
    ...toResult(saved, { model, modelLabel, provider }),
    requestedCount: prompts.length,
    // What the worker settles credits on: only what was delivered is charged.
    deliveredCount: successes.length,
    intentLabel,
  };
}

registerJobHandler(CHAT_TO_EDIT_JOB, runChatToEditJob);

module.exports = { CHAT_TO_EDIT_JOB, buildTurn };
