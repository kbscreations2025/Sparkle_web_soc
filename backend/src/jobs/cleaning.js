const { loadGoldSwatch } = require("../services/goldSwatch");
const {
  IMAGE_CLEANING_PROMPT,
  NEW_CLEANING_PROMPT,
  SHANK_CLEANING_PROMPT,
  STUDIO_CLEANING_PROMPT,
  GOLD_SWATCH_NOTE,
  COLOR_NOTE,
  buildReferenceNote,
} = require("../prompts");
const { resolveProviderModel, routeProviderCall } = require("../aiRouting");
const { recordGeneration } = require("../generationService");
const Generation = require("../models/generation");
const { createLivePreview } = require("../storage/thumbnail");
const { registerJobHandler } = require("./registry");
const { loadJobActor } = require("./actor");
const { detectIntent, intentForTool, applyIntentToPrompt, describeIntent } = require("../prompts/intent");
const { VIEW_LOCK, VIEW_CHECK, VIEW_KEEP_NOTE, REMOVE_MARKINGS_NOTE, KEEP_MARKINGS_NOTE } = require("../prompts/shared");
const { matchColour } = require("../services/colorMatch");

const CLEANING_JOB = "cleaning.generate";

/**
 * For a refinement whose image the user drew on. The marks are directions,
 * not content: without this the model may treat a circle as part of the
 * photo, or apply the change everywhere instead of where it was pointed.
 */
const ANNOTATION_NOTE =
  "MARKED-UP IMAGE: the user has drawn marks on the first image (circles, arrows, boxes, lines or text) to show WHERE the requested change applies. " +
  "Apply the change only to the marked area(s) and leave everything outside them exactly as it is. " +
  "The marks are instructions, not part of the photograph — remove every mark completely from the result and restore the jewellery and background underneath them cleanly.";

/**
 * The built-in prompt for a first-pass run, keyed by which cleaning mode's
 * page sent the request — Default and New Cleaning are the same workspace,
 * same models, same "Write my own" override, differing only in which of
 * these a plain "Clean this image" resolves to. An unrecognised key falls
 * back to Default rather than failing the run.
 */
const BUILT_IN_PROMPTS = {
  default: IMAGE_CLEANING_PROMPT,
  new: NEW_CLEANING_PROMPT,
  shank: SHANK_CLEANING_PROMPT,
  studio: STUDIO_CLEANING_PROMPT,
};

// The studio prompt's gold swatch rides as the second image of a studio first pass — see services/goldSwatch.js.

/**
 * The modes whose built-in prompt is the studio retouch (Shank Retouch is that prompt plus a brief for the
 * band), and so share its models and gold swatch: one finish across both.
 */
const STUDIO_FINISH_VARIANTS = ["studio", "shank"];

/**
 * Only a studio-finish prompt's own first pass gets the swatch: "Write my own"
 * replaces that prompt (and the note explaining the swatch), and a refinement
 * changes only what it asks for.
 */
function usesGoldSwatch({ isRefinement, customPrompt, variant }) {
  return !isRefinement && STUDIO_FINISH_VARIANTS.includes(variant) && !customPrompt?.trim();
}

/**
 * Whether this run belongs to a Shank Retouch thread: its first pass made on
 * that card, or a follow-up to a run that was. Recorded as `mode: "shank"` so
 * History names and filters it by its card (CLEANING_SUBTOOLS in
 * generations.js), the way Views Generator and Jewellery Swap runs already
 * were. A follow-up's request carries no variant, so it takes the mode of the
 * run it refines.
 */
async function isShankRun({ isRefinement, variant, parentGenerationId }) {
  if (!isRefinement) return variant === "shank";
  if (!parentGenerationId) return false;
  const parent = await Generation.findById(parentGenerationId).select("request.params.mode").lean().catch(() => null);
  return parent?.request?.params?.mode === "shank";
}

/**
 * A first-pass run sends the built-in prompt for its variant unless the user
 * wrote their own, which replaces it entirely rather than being appended to
 * it — the wording that preserves the jewellery's exact design lives only in
 * the built-in prompt, so "replace" (not "add to") is deliberate: mixing the
 * two would let a custom prompt silently fight the preservation instructions.
 *
 * A refinement is never the raw instruction either — it's wrapped so the
 * model is told which image it's editing and what to leave alone. Any
 * reference images ride along as visual inspiration only, same as Chat to
 * Edit — never something to copy into the result wholesale. The variant
 * plays no part here: once a thread exists, a refinement is the same
 * instruction wrapper regardless of which mode started it.
 */
function buildPrompt({
  isRefinement,
  instruction,
  customPrompt,
  variant,
  extraNotes,
  referenceCount = 0,
  swatch = false,
  removeMarkings = false,
}) {
  // The swatch note rides with the built-in prompt it explains, ahead of any
  // extras, so a user's "make it rose gold" still has the last word. The view
  // lock leads and its check closes the prompt: both ends are where a model
  // weighs an instruction most (see VIEW_LOCK). The markings rule follows the
  // built-in prompt directly: the form's box picks one, and Cleaning 2's
  // prompt carries no rule of its own about markings (see imageCleaning.js).
  const builtIn =
    `${VIEW_LOCK}\n\n${BUILT_IN_PROMPTS[variant] || IMAGE_CLEANING_PROMPT}${swatch ? `\n${GOLD_SWATCH_NOTE}` : ""}` +
    `\n\n${removeMarkings ? REMOVE_MARKINGS_NOTE : KEEP_MARKINGS_NOTE}` +
    `\n\n${VIEW_CHECK}`;
  if (!isRefinement && !customPrompt?.trim() && extraNotes?.trim()) {
    // "Default" plus the user's own extras: the built-in prompt still governs
    // (it is what preserves the design), with their wishes added on top.
    return (
      `${builtIn}\n\n` +
      "ADDITIONAL REQUESTS FROM THE USER — apply these as well, on top of everything above. " +
      "Where one asks for something the instructions above would otherwise prevent (for example a different metal colour, " +
      "a shadow, or brighter stones), the user's request wins for that one point only; everything else above still applies:\n" +
      extraNotes.trim()
    );
  }
  if (isRefinement) {
    return (
      `Modify this jewelry photograph (the first image) as follows: ${instruction}. ` +
      "Preserve the pure white studio background, professional lighting, and all other " +
      "photographic qualities. Only apply the specifically requested changes." +
      VIEW_KEEP_NOTE +
      " " +
      COLOR_NOTE +
      buildReferenceNote(referenceCount)
    );
  }
  return customPrompt?.trim() || builtIn;
}

/**
 * One Image Cleaning run, executed off the request that asked for it.
 *
 * This is the body the route used to run inline. Nothing about *how* a
 * generation is produced changed in the move — the provider routing, per-key
 * retry/failover and history writing are the same shared functions as before.
 * What changed is only that the caller is a worker, so the user's browser can
 * disappear mid-run without taking the work with it.
 *
 * Images arrive in `data` (the BullMQ payload), already parsed into
 * `{ mimeType, base64 }` by the route, so the worker never re-parses a data URI.
 */
async function runCleaningJob({ job, data, setProgress, withProgress }) {
  const { image, references = [], requestedModel, requestedQuality, isRefinement, instruction, customPrompt, variant, extraNotes } = data;

  const { dbUser, tenant } = await loadJobActor(job);

  // The size the person picked, when the page offers a picker. Left out (the
  // other cleaning pages, jobs queued before this) it runs at the model's best,
  // 4K where offered: qualityFor falls back to that for anything it doesn't know.
  const { provider, model, quality, modelLabel } = resolveProviderModel(requestedModel, requestedQuality);

  const swatch = usesGoldSwatch({ isRefinement, customPrompt, variant });
  const basePrompt = buildPrompt({
    isRefinement,
    instruction,
    customPrompt,
    variant,
    extraNotes,
    referenceCount: references.length,
    swatch,
    removeMarkings: data.removeMarkings === true,
  });

  // A follow-up is shaped by what it asks for — "in rose gold" recolours the
  // metal and nothing else. Cleaning works on the customer's real product, so
  // it never redesigns it: see TOOL_PROFILES in prompts/intent.js.
  const intent = isRefinement ? intentForTool(data.intent ?? detectIntent(instruction), "cleaning") : null;
  const shaped = intent ? applyIntentToPrompt({ basePrompt, instruction, intent, tool: "cleaning", referenceNote: buildReferenceNote(references.length).trim() }) : basePrompt;
  const prompt = data.annotated ? `${shaped}\n\n${ANNOTATION_NOTE}` : shaped;

  // Nearly all of a run's wall time is spent inside this one call, and the
  // providers report nothing while it is open — so the bar is walked from 20
  // to 85 against the predicted duration rather than jumping between the two
  // ends of it. `withProgress` stops the ticker however this exits.
  const { output, providerId } = await withProgress(
    { from: 20, to: 85, phase: "generating" },
    async ({ stepDone }) => {
      const result = await routeProviderCall({
        tenant,
        provider,
        modelId: model,
        prompt,
        quality,
        images: [
          { mimeType: image.mimeType, base64: image.base64 },
          // Second, where the note says it is. Sent to the model only — it is
          // not the user's input, so it stays out of the recorded inputs below.
          ...(swatch ? [loadGoldSwatch()] : []),
          ...references.map((ref) => ({ mimeType: ref.mimeType, base64: ref.base64 })),
        ],
      });

      // Every redraw comes back a little pinker than the picture it edits, and the next one starts from it.
      const output = isRefinement ? await matchColour(result.output, image, instruction) : result.output;

      // Pushed the moment the model answers, so the wait ends there rather
      // than after the upload below. Same treatment every other tool gets.
      const preview = await createLivePreview(Buffer.from(output.base64, "base64"));
      await stepDone(preview?.dataUrl ?? null);
      return { ...result, output };
    }
  );

  // The model has answered; what's left is storage, which is quick but not
  // instant — worth its own step so a stalled upload is visibly distinct from
  // a stalled generation.
  await setProgress(88, "saving");

  const shank = await isShankRun({ isRefinement, variant, parentGenerationId: data.parentGenerationId });

  const saved = await recordGeneration({
    tenant,
    user: dbUser,
    tool: "cleaning",
    conversationId: data.conversationId,
    parentGenerationId: data.parentGenerationId,
    model,
    modelLabel,
    quality,
    ...(shank ? { params: { mode: "shank" } } : {}),
    prompt,
    userPrompt: isRefinement ? instruction : customPrompt?.trim() || extraNotes?.trim() || null,
    chatTurn: data.chatTurn,
    inputImages: [
      // The original file's fingerprint rides on the uploaded photo, so a later
      // upload of the same one can be recognised — see routes/cleaning.js.
      { image, role: isRefinement ? "edited" : "uploaded", sourceChecksum: isRefinement ? null : data.sourceChecksum ?? null },
      ...references.map((ref) => ({ image: ref, role: "reference" })),
    ],
    outputImages: [{ image: output, role: "generated" }],
    providerId,
    provider,
    // Read only when this run starts the thread — see recordGeneration.
    details: data.details ?? null,
  });

  // Deliberately small, and deliberately a url rather than the image itself:
  // this value is written to Mongo, carried through Redis and pushed down a
  // socket, none of which should be moving megabytes of base64 around. The
  // client renders the url and, when it needs bytes to edit further, fetches
  // them the same way resuming a conversation from History already does.
  return {
    generationId: saved.generationId,
    conversationId: saved.conversationId,
    outputUrl: saved.outputs[0]?.url || null,
    model,
    modelLabel,
    provider,
    intentLabel: intent ? data.intentLabel ?? describeIntent(intent, "cleaning") : null,
  };
}

registerJobHandler(CLEANING_JOB, runCleaningJob);

module.exports = { CLEANING_JOB };
