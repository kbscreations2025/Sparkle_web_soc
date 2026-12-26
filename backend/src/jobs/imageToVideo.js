const { registerJobHandler } = require("./registry");
const { loadJobActor } = require("./actor");
const { toResult, historyPrompt } = require("./generationRunner");
const { routeVideoCall, routeTextCall, routeProviderCall } = require("../aiRouting");
const { recordGeneration } = require("../generationService");
const {
  buildImageAnimationPrompt,
  buildDesignSpecPrompt,
  buildTurntableSegmentPrompt,
  DEFAULT_NEGATIVE_PROMPT,
  MAX_REFERENCE_IMAGES,
  REFERENCE_MODE,
  TURNTABLE,
} = require("../prompts/video");
const { frameSize, framePhotos, filmSegments, assembleLoop } = require("../video/turntable");
const { readPiece, planStops, studioSegments, makeKeyframes, turnedWrongWay, STOP_LABELS } = require("../video/keyframes");
const gemini = require("../providers/gemini");
const openrouter = require("../providers/openrouter");

const IMAGE_TO_VIDEO_JOB = "imageToVideo.generate";

/**
 * Image to Video: one still, animated.
 *
 * Its own handler rather than the shared runner, and on its own queue lane
 * (see jobs/lanes.js), because almost nothing about it matches an image
 * job: there is one output and never a batch, the call takes minutes rather
 * than tens of seconds, and what comes back can't be previewed as it
 * arrives — Veo answers once, at the end.
 *
 * So the bar here is honest about having only two facts: the run started,
 * and the provider answered. Between them it creeps on the clock alone —
 * there is no third fact to report, and inventing one from the poll count
 * would be a progress bar measuring how often we asked, not how far along
 * the work is.
 */
registerJobHandler(IMAGE_TO_VIDEO_JOB, async ({ job, data, setProgress, withProgress }) => {
  const { dbUser, tenant } = await loadJobActor(job);
  // Older queued jobs predate `provider` and are all Veo on Gemini.
  const requestedProvider = data.provider === "openrouter" && openrouter.isKnownVideoModel(data.requestedModel) ? "openrouter" : "gemini";
  const modelId = requestedProvider === "openrouter" ? data.requestedModel : gemini.resolveVideoModel(data.requestedModel);
  const modelLabel = requestedProvider === "openrouter" ? openrouter.videoLabelFor(modelId) : gemini.videoLabelFor(modelId);

  // Older queued jobs predate `images` and carry only `image`.
  const views = (Array.isArray(data.images) && data.images.length ? data.images : [data.image]).filter(Boolean);
  const multiView = views.length > 1;

  // A turntable reads the piece its own way — see filmTurntable.
  if (data.turntable) {
    return filmTurntable({ job, data, setProgress, withProgress, dbUser, tenant, views });
  }

  const designSpec = await readDesignSpec({ tenant, views, labels: data.viewLabels, withProgress });

  const prompt = buildImageAnimationPrompt({
    camera: data.camera,
    mood: data.mood,
    description: data.description,
    /*
     * What Veo is actually handed, not what was uploaded. Telling it "the 6
     * reference images" when three arrived would have it looking for
     * pictures that are not there; the other views reached it already, as
     * the design spec.
     */
    viewCount: Math.min(views.length, MAX_REFERENCE_IMAGES),
    designSpec,
    // Kling refuses a prompt over 2,500 characters — compacted to fit.
    maxLength: requestedProvider === "openrouter" ? openrouter.videoPromptLimit(modelId) : null,
  });

  /*
   * Two different Veo modes, not one with an extra argument. A single still
   * is a first frame: the clip literally opens on the user's photo. Several
   * views go in as ASSET references instead — the SDK rejects `image`
   * alongside them — so Veo rebuilds the piece from every angle and composes
   * its own opening frame. That is the trade: the back of the ring is real
   * on an orbit, and the first frame is no longer pinned.
   */
  const viewInput = multiView
    ? {
        image: undefined,
        // Only the first three: Veo refuses a fourth. The others have
        // already done their work in the design spec above.
        referenceImages: views
          .slice(0, MAX_REFERENCE_IMAGES)
          .map((view) => gemini.assetVideoReference(view, REFERENCE_MODE.referenceType)),
      }
    : { image: { imageBytes: views[0].base64, mimeType: views[0].mimeType }, referenceImages: undefined };

  const { output, providerId, provider } = await withProgress(
    { from: 15, to: 80, phase: "generating" },
    async ({ stepDone }) => {
      const result = await routeVideoCall({
        tenant,
        provider: requestedProvider,
        modelId,
        prompt,
        // The raw views, for an OpenRouter key — same first-frame vs
        // references split, capped the same way.
        views: views.slice(0, MAX_REFERENCE_IMAGES).map((view) => ({ mimeType: view.mimeType, base64: view.base64 })),
        image: viewInput.image,
        config: {
          numberOfVideos: 1,
          aspectRatio: data.aspectRatio,
          resolution: data.resolution,
          durationSeconds: data.durationSeconds,
          /*
           * Reference mode rejects a negative prompt outright, so in that
           * mode the "don't redesign the piece" guardrails live only in the
           * prompt — which is why buildImageAnimationPrompt opens with them
           * rather than relying on this list.
           */
          ...(multiView ? {} : { negativePrompt: DEFAULT_NEGATIVE_PROMPT }),
          ...(viewInput.referenceImages ? { referenceImages: viewInput.referenceImages } : {}),
        },
      });
      await stepDone(null);
      return result;
    }
  );

  // Deliberately its own phase with a long tail: a 1080p clip is tens of
  // megabytes, and the upload after the model answers is a real part of the
  // wait rather than a rounding error the way it is for an image.
  await setProgress(85, "saving");

  const saved = await recordGeneration({
    tenant,
    user: dbUser,
    tool: "image_to_video",
    conversationId: data.conversationId,
    parentGenerationId: data.parentGenerationId || null,
    model: modelId,
    modelLabel,
    provider,
    quality: data.resolution,
    prompt,
    userPrompt: data.description || null,
    params: {
      camera: data.camera ?? null,
      mood: data.mood ?? null,
      aspectRatio: data.aspectRatio,
      resolution: data.resolution,
      durationSeconds: data.durationSeconds,
      viewCount: views.length,
      /** The slot each photo was put in ("Front", "Side"…), in their order — shown beside them when the clip is reopened. */
      viewLabels: data.viewLabels || null,
      /** What the vision pass read off the photos — so a bad clip can be traced to a bad reading. */
      designSpec: designSpec || null,
    },
    // The stills the clip was made from. The first is also what the video's
    // poster frame is rendered from — see recordGeneration — so the order
    // the user uploaded in is kept rather than sorted.
    inputImages: views.map((view) => ({ image: view, role: "uploaded" })),
    outputImages: [{ image: output, role: "generated" }],
    durationMs: data.durationSeconds * 1000,
    providerId,
  });

  return toResult(saved, {
    /** So the client renders a player rather than an `<img>` that can't load. */
    outputType: "video",
    durationSeconds: data.durationSeconds,
    model: modelId,
    modelLabel,
    provider,
  });
});

/**
 * Reads the piece into a written specification before filming it, for a
 * clip to be held to (see DESIGN_SPEC_PROMPT).
 *
 * Best-effort on purpose. This is a paid, minutes-long run, and a clip
 * made without the spec is still a clip — losing the whole job because a
 * text model was briefly unavailable would be a far worse trade than
 * filming with the standard guardrails alone. Failure is logged and the
 * run continues.
 */
async function readDesignSpec({ tenant, views, labels, withProgress }) {
  return withProgress({ from: 5, to: 15, phase: "analysing" }, async ({ stepDone }) => {
    try {
      const { output } = await routeTextCall({
        tenant,
        modelId: gemini.DEFAULT_TEXT_MODEL,
        prompt: buildDesignSpecPrompt(views.length, labels || []),
        images: views.map((view) => ({ mimeType: view.mimeType, base64: view.base64 })),
      });
      await stepDone(null);
      return output?.text?.trim() || null;
    } catch (err) {
      console.error("[imageToVideo] design analysis failed, filming without it:", err.message);
      await stepDone(null);
      return null;
    }
  });
}

/**
 * The turntable: a full turn filmed as quarter-turn segments, each pinned to
 * a frame at both ends. The model only animates the turn between two known
 * views; the segments are then evened out and joined into one seamless loop
 * (video/turntable.js), turning whichever way was asked for (`data.spin`).
 * A studio turn films as few quarters as make the whole (studioSegments).
 *
 * What the segments are pinned to:
 *  - a studio 360° (`data.studio`, every run since 2026-12-03): matching
 *    studio frames drawn from the photos — whatever they are, however they
 *    were shot — at one camera height, distance and light on pure white
 *    (video/keyframes.js). If drawing them fails, it films between the
 *    photos as they are, below, when there are two angles to film between.
 *  - otherwise the person's photos as they are, letterboxed to the clip's
 *    shape, on the plan the route made from them (queueTurntable).
 *
 * All segments are filmed at once and checked; one that snapped or turned
 * back is filmed again (filmSegments). Extra takes are on us: the run is
 * priced by its segments, not its takes.
 */
async function filmTurntable({ job, data, setProgress, withProgress, dbUser, tenant, views }) {
  const size = frameSize(data.resolution, data.aspectRatio);
  const log = (message) => console.warn(`[imageToVideo] turntable job ${job._id}: ${message}`);

  const prepared =
    (data.studio && (await prepareStudioTurn({ data, tenant, views, size, withProgress, log }))) ||
    (await preparePhotoTurn({ data, tenant, views, size, withProgress }));
  const { frames, segments, loop, designSpec, studio } = prepared;

  const segmentPrompt = (segment) => buildTurntableSegmentPrompt({ ...segment, designSpec, description: data.description, studio });
  const film = async (segment) => {
    const result = await routeVideoCall({
      tenant,
      provider: "openrouter",
      modelId: TURNTABLE.model,
      prompt: segmentPrompt(segment),
      frames: { first: frames[segment.fromPin], last: frames[segment.toPin] },
      // A turntable has nothing to say; silence is also cheaper.
      generateAudio: false,
      config: { aspectRatio: data.aspectRatio, resolution: data.resolution, durationSeconds: segment.seconds },
    });
    return { ...result, buffer: Buffer.from(result.output.base64, "base64") };
  };

  const { filmed, scores } = await withProgress(
    { from: studio ? 30 : 15, to: 78, phase: "generating", steps: segments.length },
    ({ stepDone }) =>
      filmSegments({
        segments,
        film,
        aspectRatio: data.aspectRatio,
        white: studio,
        wentWrongWay: prepared.wentWrongWay,
        onFilmed: () => stepDone(null),
        log,
      })
  );

  await setProgress(82, "joining");
  const clip = await assembleLoop(
    filmed.map((take) => take.buffer),
    {
      loop,
      degrees: loop.map(({ segment }) => segments[segment].degrees),
      leftToRight: data.spin === "left-to-right",
      loopSeconds: data.clipSeconds,
      fps: TURNTABLE.fps,
      aspectRatio: data.aspectRatio,
      white: studio,
      ...size,
    }
  );

  await setProgress(90, "saving");
  const modelLabel = openrouter.videoLabelFor(TURNTABLE.model);
  const prompt = historyPrompt(segments.map(segmentPrompt));

  const saved = await recordGeneration({
    tenant,
    user: dbUser,
    tool: "image_to_video",
    conversationId: data.conversationId,
    parentGenerationId: data.parentGenerationId || null,
    model: TURNTABLE.model,
    modelLabel,
    provider: "openrouter",
    quality: data.resolution,
    prompt,
    userPrompt: data.description || null,
    params: {
      mode: "turntable",
      camera: "orbit",
      aspectRatio: data.aspectRatio,
      resolution: data.resolution,
      durationSeconds: data.clipSeconds,
      angles: prepared.angles,
      segmentSeconds: segments.map((segment) => segment.seconds),
      halfTurn: prepared.halfTurn,
      spin: data.spin ?? null,
      /** Filmed between drawn studio frames rather than the photos as they are. */
      studio,
      /** What the vision pass read off the photos — so a bad turn can be traced to a bad reading. */
      reading: prepared.reading ?? null,
      // How well each segment carried on from the one before (1 = fully; below 0.6 it turned back).
      turnScores: scores.map((score) => Number(score.toFixed(2))),
      viewCount: views.length,
      /** The slot each photo below was put in, in their (reordered) order — shown beside them when the clip is reopened. */
      viewLabels: prepared.viewLabels,
      designSpec: designSpec || null,
    },
    // The photos, the front first — it is what the clip opens on, and what
    // the poster is drawn from.
    inputImages: prepared.photos.map((image) => ({ image, role: "uploaded" })),
    outputImages: [{ image: { mimeType: "video/mp4", base64: clip.toString("base64") }, role: "generated" }],
    durationMs: data.clipSeconds * 1000,
    providerId: filmed[0].providerId,
  });

  return toResult(saved, {
    outputType: "video",
    durationSeconds: data.clipSeconds,
    turntable: true,
    // Charged for the seconds filmed on the first takes — retakes are on us.
    deliveredCount: segments.reduce((sum, segment) => sum + segment.seconds, 0),
    model: TURNTABLE.model,
    modelLabel,
    provider: "openrouter",
  });
}

/**
 * A studio 360°'s frames: the photos read, the stops planned and drawn, the
 * frames lined up (video/keyframes.js). Null when they could not be drawn —
 * the turn is then filmed between the photos as they are.
 *
 * The reading is best-effort like every analysis here: without it the stops
 * are planned from the slot names, as the turntable always did.
 */
async function prepareStudioTurn({ data, tenant, views, size, withProgress, log }) {
  // The Front first, when there is one: every other photo is judged against it,
  // and the clip opens on it. Without one, the reading decides where the front
  // is and the opening frame is drawn (video/keyframes.js).
  const labels = data.viewLabels || [];
  const frontAt = Math.max(0, labels.indexOf("Front"));
  const order = [frontAt, ...views.map((_, i) => i).filter((i) => i !== frontAt)];
  const photos = order.map((i) => views[i]);
  const photoLabels = order.map((i) => labels[i] ?? null);

  const callText = async ({ prompt, images, responseSchema, maxOutputTokens }) =>
    (
      await routeTextCall({
        tenant,
        provider: "openrouter",
        modelId: TURNTABLE.readerModel,
        prompt,
        images,
        responseSchema,
        thinkingBudget: 2048,
        ...(maxOutputTokens ? { maxOutputTokens } : {}),
      })
    ).output?.text ?? "";
  const callImage = async ({ prompt, images, aspectRatio }) =>
    (
      await routeProviderCall({
        tenant,
        provider: "openrouter",
        modelId: TURNTABLE.keyframeModel,
        prompt,
        images,
        quality: TURNTABLE.keyframeQuality,
        aspectRatio,
      })
    ).output;

  const reading = await withProgress({ from: 5, to: 12, phase: "analysing" }, async ({ stepDone }) => {
    try {
      return await readPiece({ views: photos, labels: photoLabels, callText });
    } catch (err) {
      log(`reading the photos failed, planning from their slots: ${err.message}`);
      return null;
    } finally {
      await stepDone(null);
    }
  });
  if (!reading) log("the reading came back unreadable — planning from the slots");

  const plan = planStops({ reading, views: photos, labels: photoLabels });
  try {
    const frames = await withProgress(
      { from: 12, to: 30, phase: "framing", steps: plan.stops.filter((stop) => !stop.mirror).length },
      ({ stepDone }) =>
        makeKeyframes({
          views: photos,
          reading,
          plan,
          size,
          aspectRatio: data.aspectRatio,
          callImage,
          callText,
          onStop: () => stepDone(null),
          log,
        })
    );
    return {
      frames,
      ...studioSegments(plan, data.clipSeconds),
      // On a piece alike from behind, toward and away can't be told apart: a check would only fail good takes.
      wentWrongWay: plan.halfTurn || reading?.sameFromBehind ? undefined : (buffer, segment) => turnedWrongWay({ buffer, segment, frames, callText, log }),
      designSpec: reading?.spec || null,
      studio: true,
      halfTurn: plan.halfTurn,
      angles: plan.stops.map((stop) => STOP_LABELS[stop.id]),
      reading,
      photos,
      viewLabels: photoLabels,
    };
  } catch (err) {
    log(`could not draw the studio frames (${err.message}) — filming between the photos as they are`);
    return null;
  }
}

/**
 * The turn pinned to the photos as they are, letterboxed to the clip's shape,
 * on the plan the route made from them. It needs two different angles to film
 * between, which a studio 360° from one photo does not have.
 */
async function preparePhotoTurn({ data, tenant, views, size, withProgress }) {
  if (!Array.isArray(data.pinned) || data.pinned.length < 2 || (!data.segments && !data.segmentSeconds)) {
    const err = new Error("Couldn't prepare the 360° frames this time. Please try again — adding a Side photo helps.");
    err.expose = true;
    err.noRetry = true;
    throw err;
  }

  const designSpec = await readDesignSpec({ tenant, views, labels: data.viewLabels, withProgress });
  const pinned = data.pinned.map((entry) => ({ ...entry, image: views[entry.index] }));
  const frames = await framePhotos(
    pinned.map((entry) => entry.image),
    size
  );

  // Jobs queued before plans existed: every neighbouring pair, played once.
  const segments =
    data.segments ??
    pinned.map((entry, index) => {
      const next = (index + 1) % pinned.length;
      return {
        fromPin: index,
        toPin: next,
        from: entry.label,
        to: pinned[next].label,
        degrees: (pinned[next].degrees - entry.degrees + 360) % 360 || 360,
        seconds: data.segmentSeconds[index],
      };
    });

  return {
    frames,
    segments,
    loop: (data.loop ?? segments.map((_, index) => index)).map((segment) => ({ segment })),
    designSpec,
    studio: false,
    halfTurn: Boolean(data.halfTurn),
    angles: pinned.map((entry) => entry.label),
    reading: null,
    photos: pinned.map((entry) => entry.image),
    viewLabels: pinned.map((entry) => entry.label),
  };
}

module.exports = { IMAGE_TO_VIDEO_JOB };
