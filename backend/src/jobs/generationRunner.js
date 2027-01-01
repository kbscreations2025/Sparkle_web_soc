const { resolveProviderModel, routeProviderCall } = require("../aiRouting");
const { recordGeneration } = require("../generationService");
const { createLivePreview } = require("../storage/thumbnail");
const { buildReferenceNote } = require("../prompts/shared");
const { ASPECT_RATIOS } = require("../prompts/textToImage");
const { requestNote, askedShape } = require("../prompts/request");
const { matchColour } = require("../services/colorMatch");
const {
  detectIntent,
  intentForTool,
  refineCountFor,
  applyIntentToPrompt,
  describeIntent,
  firstViewNote,
  TOOL_PROFILES,
} = require("../prompts/intent");
const { loadJobActor } = require("./actor");

/**
 * The body every image-generating job shares.
 *
 * Each tool differs only in the words it sends and which images go with them —
 * loading the actor, resolving the model, fanning variations out in parallel,
 * writing history and shaping the result are identical across all of them. A
 * tool supplies its prompts through `buildPrompt`/`buildRefinePrompt`; this
 * runs them.
 *
 * Variations run concurrently rather than as separate queued jobs, so one
 * "Generate" stays one row in the queue rail and one generation in History.
 * A variation that fails is left out rather than failing the batch — only what
 * actually came back is recorded.
 */

const MAX_IMAGE_COUNT = 8;
/**
 * What a text-driven run produces when the client names no count.
 *
 * The photo-driven tools pass their own fallback of 1 at the route, so this is
 * only ever the text default — it must stay in step with the picker's default
 * in the frontend's `DEFAULT_IMAGE_COUNT`.
 */
const DEFAULT_IMAGE_COUNT = 2;

/** Clamps whatever the client asked for into what a run is allowed to produce. */
function clampCount(count, fallback = DEFAULT_IMAGE_COUNT) {
  return Math.max(1, Math.min(MAX_IMAGE_COUNT, Math.round(Number(count)) || fallback));
}

/**
 * The current trend one image follows — sent when the Jewelry Builder asks
 * for the latest trends (a "Trending" or "Modern" design, or one trend picked
 * from its row; see services/trends.js). Added after the tool's own words and
 * before `closeWith`, so it shapes the design and the description still decides.
 */
function trendDirection({ label, cue }) {
  return [
    `TRENDING DIRECTION FOR THIS IMAGE — ${label}: ${cue}`,
    "Design the piece in this current trend so it looks fresh and of the moment, while keeping every specification above (jewellery type, metal, stones, setting). Where the trend and a specification disagree, the specification wins.",
  ].join("\n");
}

/**
 * The prompt recorded in History. With one set of words it is simply them;
 * with several it is all of them, since no single one explains the run.
 */
function historyPrompt(prompts) {
  return prompts.join("\n\n─────\n\n");
}

/**
 * The runner's `buildShots` for a run that asked for design variations on a
 * reference photo (Text to Image, Text to Sketch): one image per variation,
 * each from the tool's own `buildVariationPrompt`. Nothing otherwise, so the
 * tool's `buildPrompt` applies — spread it into the runner's arguments.
 */
function designVariationShots(data, buildVariationPrompt) {
  if (!data?.designVariations || !data.sourceImages?.length) return {};
  return {
    buildShots: ({ data: payload, count }) =>
      Array.from({ length: count }, (_, index) =>
        buildVariationPrompt({
          description: payload.prompt,
          style: payload.style,
          aspect: payload.aspect,
          index,
          total: count,
        })
      ),
  };
}

/**
 * Edits one picture, once per prompt and all at the same time, and returns what
 * came back. An edit that fails is left out; only when none worked does it throw.
 *
 * @param images        what goes to the model; each result keeps the shape of the first
 * @param colourAnchors the picture, or pictures, each result keeps the colours of:
 *                      every redraw comes back a little pinker than what it edits,
 *                      and the next one starts from it
 */
async function runEdits({ tenant, provider, model, quality, prompts, images, colourAnchors, instruction, setProgress, withProgress }) {
  const sent = images.map(({ mimeType, base64 }) => ({ mimeType, base64 }));
  const settled = await withProgress({ from: 20, to: 85, phase: "generating", steps: prompts.length }, ({ stepDone }) =>
    Promise.allSettled(
      prompts.map(async (prompt) => {
        const result = await routeProviderCall({ tenant, provider, modelId: model, prompt, quality, images: sent, aspectRatio: askedShape(instruction), keepShape: true });
        const output = await matchColour(result.output, colourAnchors, instruction);

        // Shown while the result is still being uploaded and recorded, so the
        // wait ends when the model answers rather than when storage does.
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
  return successes;
}

/**
 * @param tool              A key from GENERATION_TOOLS, for history and audit.
 * @param buildPrompt       `({ data, count }) => string` for an initial run.
 *                          Every variation is sent the same words.
 * @param buildShots        `({ data, count }) => string[]` instead, when the
 *                          variations are not the same request repeated —
 *                          Campaign Kit's four shots are four different
 *                          prompts, and a count of N identical ones is just
 *                          the common case of this. Wins over `buildPrompt`.
 * @param buildRefinePrompt `({ instruction, referenceCount, data }) => string`
 *                          for a follow-up. `data` is there for a tool whose
 *                          references aren't all alike: Lifestyle re-attaches
 *                          the original jewellery photos as ground truth
 *                          alongside any style reference, and the prompt has
 *                          to say which is which.
 *
 * `data` is the BullMQ payload. Images arrive already parsed as
 * `{ mimeType, base64 }` — the route does that, so the worker never re-parses
 * a data URI:
 *   · `sourceImages`  what an initial run sends to the model (may be empty)
 *   · `refineImage`   the image a follow-up edits
 *   · `references`    extra images attached to a follow-up, inspiration only
 */
async function runGenerationJob({
  job,
  data,
  setProgress,
  withProgress,
  tool,
  buildPrompt,
  buildShots,
  buildRefinePrompt,
  /** `(data) => string` — what closes every prompt of a first run, after the trend it follows. */
  closeWith,
  /** Extra per-tool knobs to record on the generation, beside `quality`. */
  params,
  /**
   * `({ saved, delivered, data, dbUser }) => object` — for a tool that keeps
   * a document of its own beside the generation (Campaign Kit's deck).
   * Runs after the images are stored, so it can point at them rather than
   * holding a second copy. Returns fields merged into the job result.
   */
  persist,
  /**
   * `async ({ output, shot, regenerate }) => output` — for a tool whose image
   * isn't finished when the model answers: Replacement puts the photo's own
   * pixels back around the new piece. `regenerate()` asks the model again,
   * for an answer that can't be used, with anything passed to it added to the
   * prompt. First-run shots only; runs before the
   * live preview, so what arrives on screen is what is stored.
   */
  finishImage,
}) {
  const { dbUser, tenant } = await loadJobActor(job);
  const { provider, model, quality, modelLabel } = resolveProviderModel(
    data.requestedModel,
    data.requestedQuality
  );

  const common = { tenant, user: dbUser, tool, model, modelLabel, quality, provider, params, chatTurn: data.chatTurn };

  if (data.isRefinement) {
    const { refineImage, references = [], instruction, displayPrompt } = data;

    /*
     * What the follow-up asks for was read in the route, before pricing (see
     * prompts/intent.js) — re-read here only for a job queued before that
     * existed. "More designs" fans out into several images, each told to
     * differ from the rest; anything else is one image, as always.
     */
    const intent = intentForTool(data.intent ?? detectIntent(instruction), tool);
    const variations = Math.max(1, Math.min(MAX_IMAGE_COUNT, Number(data.count) || refineCountFor(intent, tool)));
    const basePrompt = buildRefinePrompt({ instruction, referenceCount: references.length, data, intent });
    // A view has a prompt of its own, made of what was asked.
    const closing = intent.views?.length ? "" : requestNote(instruction, { edit: true, marked: data.annotated });
    const prompts = Array.from(
      { length: variations },
      (_, index) =>
        applyIntentToPrompt({
          basePrompt,
          instruction,
          intent,
          tool,
          referenceNote: buildReferenceNote(references.length).trim(),
          variationIndex: index,
          variationTotal: variations,
        }) + closing
    );
    const successes = await runEdits({
      tenant,
      provider,
      model,
      quality,
      prompts,
      images: [refineImage, ...references],
      colourAnchors: refineImage,
      instruction,
      setProgress,
      withProgress,
    });

    const saved = await recordGeneration({
      ...common,
      conversationId: data.conversationId,
      parentGenerationId: data.parentGenerationId,
      prompt: historyPrompt(prompts),
      userPrompt: displayPrompt || instruction,
      inputImages: [
        { image: refineImage, role: "edited" },
        ...references.map((ref) => ({ image: ref, role: "reference" })),
      ],
      outputImages: successes.map((entry) => ({ image: entry.output, role: "generated" })),
      providerId: successes[0].providerId,
    });

    return {
      ...toResult(saved, { model, modelLabel, provider }),
      requestedCount: variations,
      deliveredCount: successes.length,
      intentLabel: data.intentLabel ?? describeIntent(intent, tool, successes.length),
    };
  }

  const requestedCount = clampCount(data.count, data.defaultCount);
  const sourceImages = data.sourceImages ?? [];

  /*
   * A tool that varies its prompt per shot decides how many there are; for
   * everything else it is the count the user asked for, repeated.
   *
   * A shot may be a bare prompt string, or `{ prompt, images }` when it
   * needs a different set of pictures from the others — Campaign Kit's
   * studio shots must not receive the model photo, or a hand appears in a
   * "jewelry only" frame.
   */
  const trendCues = Array.isArray(data.trendCues) ? data.trendCues : [];
  const brief = data.change ?? data.prompt ?? data.description ?? data.notes;
  // "a gold ring, top view", on the tools that design a piece. On the others the words describe a scene or a photo.
  const closing =
    (closeWith?.(data) ?? "") +
    (TOOL_PROFILES[tool]?.designTool ? firstViewNote(brief) : "") +
    requestNote(brief, { pictures: sourceImages.length > 0 });
  const shots = (
    buildShots
      ? buildShots({ data, count: requestedCount })
      : Array.from({ length: requestedCount }, () => buildPrompt({ data, count: requestedCount }))
  )
    .map((shot) => (typeof shot === "string" ? { prompt: shot, images: sourceImages } : { images: sourceImages, ...shot }))
    // One trend per image, in turn: a run of four reads as four current
    // directions rather than the same one four times.
    .map((shot, index) =>
      trendCues.length ? { ...shot, prompt: `${shot.prompt}\n\n${trendDirection(trendCues[index % trendCues.length])}` } : shot
    )
    .map((shot) => ({ ...shot, prompt: shot.prompt + closing }));
  const count = shots.length;
  const prompt = historyPrompt(shots.map((shot) => shot.prompt));

  // One slice of the bar per variation, and each one reports the moment it
  // lands: the user sees the first image while the rest are still running,
  // and the percentage moves on facts rather than on a clock alone.
  const settled = await withProgress({ from: 20, to: 85, phase: "generating", steps: count }, ({ stepDone }) =>
    Promise.allSettled(
      shots.map(async (shot) => {
        const call = (added = "") =>
          routeProviderCall({
            tenant,
            provider,
            modelId: model,
            prompt: shot.prompt + added,
            quality,
            // The shape picked on the page. In the prompt alone it is ignored, and the picture comes back square.
            aspectRatio: data.aspectRatio || ASPECT_RATIOS[data.aspect ?? data.options?.aspect] || null,
            images: shot.images.map(({ mimeType, base64 }) => ({ mimeType, base64 })),
          });
        let result = await call();
        if (finishImage) {
          const output = await finishImage({ output: result.output, shot, regenerate: async (added) => (await call(added)).output });
          result = { ...result, output };
        }

        // Best-effort, and awaited only so the bar and the preview move
        // together: a preview that fails still leaves a counted variation.
        const preview = await createLivePreview(Buffer.from(result.output.base64, "base64"));
        await stepDone(preview?.dataUrl ?? null);
        return result;
      })
    )
  );

  /*
   * Which shot each delivered image came from, in order.
   *
   * `settled` is index-aligned with `shots` — `Promise.allSettled` keeps
   * order — but filtering the failures out loses that alignment, and a tool
   * whose shots differ from one another (Campaign Kit) needs to know which
   * label belongs to which picture. Zipped here before the filter, so both
   * this and `successes` stay in the same order as the outputs recorded
   * below.
   */
  const delivered = shots
    .map((shot, index) => (settled[index].status === "fulfilled" ? shot : null))
    .filter(Boolean);

  const successes = settled.filter((entry) => entry.status === "fulfilled").map((entry) => entry.value);
  if (successes.length === 0) {
    const firstFailure = settled.find((entry) => entry.status === "rejected");
    throw firstFailure ? firstFailure.reason : new Error("Every variation failed to generate");
  }

  // A variation that failed never reported a step, so the bar would stop short
  // of the band. Close the gap rather than leaving it stuck below 85%.
  await setProgress(88, "saving");

  const saved = await recordGeneration({
    ...common,
    conversationId: data.conversationId,
    // Set only when a follow-up is run as a fresh render — Sketch to Image,
    // when the turn was typed on the sketch itself — so it still hangs off
    // the turn before it.
    parentGenerationId: data.parentGenerationId ?? null,
    prompt,
    userPrompt: data.userPrompt ?? null,
    // What the run was given, if anything — the sketch, the photo, the
    // reference. `sourceRoles` lets a tool that sends a mixed set say which
    // is which: Lifestyle's first image is the model and the rest are the
    // pieces, and recording all of them as "uploaded" would lose that.
    inputImages: sourceImages.map((image, index) => ({ image, role: data.sourceRoles?.[index] || "uploaded" })),
    // A library model photo, recorded by reference rather than uploaded again.
    inputPointers: data.inputPointers ?? [],
    outputImages: successes.map((entry) => ({ image: entry.output, role: "generated" })),
    // One provider serves a whole run; the first success stands in for all of them.
    providerId: successes[0].providerId,
  });

  /*
   * A tool that keeps a document of its own writes it here, once the
   * generation exists and its outputs are stored — so the document can
   * point at both. `saved.outputs` is in the same order as `delivered`.
   */
  const extra = (await persist?.({ saved, delivered, data, dbUser, tenant, provider, model, modelLabel })) ?? {};

  return {
    ...toResult(saved, { model, modelLabel, provider }),
    requestedCount: count,
    deliveredCount: successes.length,
    // What the route read the request as, when it read one ("3 design
    // variations") — the chat shows it under the result.
    ...(data.intentLabel ? { intentLabel: data.intentLabel } : {}),
    ...extra,
  };
}

/**
 * Deliberately small, and deliberately urls rather than the images themselves:
 * this is written to Mongo, carried through Redis and pushed down a socket,
 * none of which should be moving megabytes of base64 around.
 *
 * `fields` follow the stored outputs: the model that ran, and anything else a
 * tool's result carries.
 */
function toResult(saved, fields) {
  return {
    generationId: saved.generationId,
    conversationId: saved.conversationId,
    outputUrl: saved.outputs[0]?.url || null,
    outputUrls: saved.outputs.map((entry) => entry.url),
    // A Chat to Edit turn's — the page sends it back with the next edit of this picture.
    ...(saved.look ? { look: saved.look } : {}),
    ...fields,
  };
}

module.exports = {
  runGenerationJob,
  runEdits,
  clampCount,
  toResult,
  historyPrompt,
  designVariationShots,
  MAX_IMAGE_COUNT,
  DEFAULT_IMAGE_COUNT,
};
