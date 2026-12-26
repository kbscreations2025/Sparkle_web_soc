const express = require("express");
const { requireAuth, requirePermission } = require("../middleware/auth");
const { queueGeneration, parseImages } = require("./queueGeneration");
const { IMAGE_TO_VIDEO_JOB } = require("../jobs/imageToVideo");
const {
  CAMERA_STYLES,
  SCRIPT_CAMERA,
  SCRIPT_MAX,
  MOOD_STYLES,
  ASPECT_RATIOS,
  DEFAULT_ASPECT_RATIO,
  RESOLUTIONS,
  DEFAULT_RESOLUTION,
  DEFAULT_DURATION,
  MIN_DURATION,
  MAX_DURATION,
  MAX_VIEWS,
  REFERENCE_MODE,
  TURNTABLE,
} = require("../prompts/video");
const { planTurntable, segmentSeconds } = require("../video/turntable");
const gemini = require("../providers/gemini");
const openrouter = require("../providers/openrouter");

const router = express.Router();

/**
 * Which provider a requested video model belongs to. Veo ids stay on Gemini
 * (with OpenRouter as a priority-ordered fallback, see routeVideoCall);
 * Kling, Wan and Seedance exist only on OpenRouter. Anything unknown —
 * including Sora 2 Pro, which OpenRouter no longer offers — falls back to
 * the default Veo model.
 */
function resolveVideoModel(requested) {
  if (openrouter.isKnownVideoModel(requested)) {
    const spec = openrouter.OPENROUTER_VIDEO_MODELS[requested];
    return { provider: "openrouter", modelId: requested, label: spec.label, durations: spec.durations, resolutions: spec.resolutions };
  }
  const modelId = gemini.resolveVideoModel(requested);
  return { provider: "gemini", modelId, label: gemini.videoLabelFor(modelId), durations: null, resolutions: RESOLUTIONS };
}

/** The allowed length closest to what was asked for. */
function nearest(value, allowed) {
  const wanted = Number(value) || DEFAULT_DURATION;
  return allowed.reduce((best, option) => (Math.abs(option - wanted) < Math.abs(best - wanted) ? option : best), allowed[0]);
}

router.use(requireAuth, requirePermission("tool.image_to_video.run"));

/** Clamps a requested clip length into what the API will actually accept. */
function clampDuration(value) {
  const seconds = Math.round(Number(value)) || DEFAULT_DURATION;
  return Math.max(MIN_DURATION, Math.min(MAX_DURATION, seconds));
}

/** The client's angle names for the first `count` views, bounded; null when it sent none. */
function readViewLabels(viewLabels, count) {
  return Array.isArray(viewLabels) ? viewLabels.slice(0, count).map((label) => String(label).slice(0, 24)) : null;
}

/** Falls back to the default for anything not on the list, never passing it through. */
function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

/**
 * The 360° turntable (see jobs/imageToVideo.js filmTurntable): a studio 360°
 * from whatever photos came — any one or two angles are enough.
 *
 * The job reads the photos and draws one matching set of studio frames to
 * film between (video/keyframes.js): the slots the photos sit in are hints,
 * the photos may be shot however they were, and with no Front photo the
 * front is drawn from the others.
 *
 * Held for the most a 360° can film — four quarter-turns, each a little longer
 * than its share of the loop — and charged for what the job actually filmed:
 * a piece whose two sides match settles at half, or a quarter when it is alike
 * from behind too (studioSegments).
 *
 * The plan for the photos as they are (planTurntable) still rides along, for
 * the job to fall back on if the studio frames can't be drawn. It needs two
 * different angles; with only a Front there is nothing to fall back to.
 */
function queueTurntable(req, res, { parsedViews, viewLabels, description, aspectRatio, resolution, durationSeconds, spin, preview, conversationId }) {
  const labels = readViewLabels(viewLabels, parsedViews.length) ?? [];

  const clipSeconds = nearest(durationSeconds || TURNTABLE.defaultLength, TURNTABLE.lengths);
  const heldSeconds = segmentSeconds({
    loopSeconds: clipSeconds,
    degrees: [90, 90, 90, 90],
    min: TURNTABLE.minSegmentSeconds,
    max: TURNTABLE.maxSegmentSeconds,
  }).reduce((sum, seconds) => sum + seconds, 0);

  const pinned = TURNTABLE.angles
    .map((angle) => ({ label: angle.label, degrees: angle.degrees, index: labels.indexOf(angle.label) }))
    .filter((angle) => angle.index >= 0);
  const photoPlan = pinned[0]?.label === "Front" && pinned.length >= 2 ? planTurntable({ pinned, images: parsedViews, loopSeconds: clipSeconds }) : null;
  const fallback = photoPlan && !photoPlan.error ? photoPlan : null;

  const pickedResolution = oneOf(resolution, RESOLUTIONS, DEFAULT_RESOLUTION);
  const pickedAspect = oneOf(aspectRatio, ASPECT_RATIOS, DEFAULT_ASPECT_RATIO);
  const label = openrouter.videoLabelFor(TURNTABLE.model);

  return queueGeneration(req, res, {
    type: IMAGE_TO_VIDEO_JOB,
    tool: "image_to_video",
    request: {
      provider: "openrouter",
      // Sampled apart from ordinary clips by the duration estimator: reading,
      // drawing the frames, then filming several segments at once and joining
      // them is its own kind of wait.
      model: `${TURNTABLE.model}:${pickedResolution}:${clipSeconds}s:studio360`,
      modelId: TURNTABLE.model,
      modelLabel: label,
      quality: pickedResolution,
      durationSeconds: heldSeconds,
      aspectRatio: pickedAspect,
      mode: "turntable",
    },
    payload: {
      turntable: true,
      studio: true,
      image: parsedViews[0],
      images: parsedViews,
      viewLabels: labels,
      // The fallback: the photos pinned as they are.
      pinned: fallback ? pinned : null,
      segments: fallback?.segments ?? null,
      loop: fallback?.loop ?? null,
      halfTurn: fallback?.halfTurn ?? false,
      spin: oneOf(spin, TURNTABLE.spins, TURNTABLE.spins[0]),
      clipSeconds,
      description: description || null,
      camera: "orbit",
      aspectRatio: pickedAspect,
      resolution: pickedResolution,
      durationSeconds: clipSeconds,
      requestedModel: TURNTABLE.model,
      provider: "openrouter",
      conversationId: conversationId || null,
    },
    preview,
    message: `queued a ${clipSeconds}s studio 360° from ${parsedViews.length} photo${parsedViews.length === 1 ? "" : "s"} on ${label}`,
  });
}

router.post("/", async (req, res) => {
  const {
    image,
    images,
    viewLabels,
    description,
    model: requestedModel,
    camera,
    mood,
    aspectRatio,
    resolution,
    durationSeconds,
    preview,
    conversationId,
    turntable,
    spin,
  } = req.body || {};

  /*
   * One piece, several views of it. `image` is still accepted so older
   * clients keep working, and anything past the cap is dropped rather than
   * refused — losing the seventh angle is a better outcome than losing the
   * run. Only the first three reach Veo as references (see MAX_VIEWS); the
   * rest are read by the design-spec pass in the handler.
   */
  const parsedViews = parseImages(Array.isArray(images) && images.length ? images : image).slice(0, MAX_VIEWS);
  if (!parsedViews.length) {
    return res.status(400).json({ status: "error", message: "upload a jewellery photo first", code: "invalid" });
  }

  if (turntable) {
    return queueTurntable(req, res, { parsedViews, viewLabels, description, aspectRatio, resolution, durationSeconds, spin, preview, conversationId });
  }

  const scripted = camera === SCRIPT_CAMERA;
  const scriptLength = String(description ?? "").trim().length;
  if (scripted && (!scriptLength || scriptLength > SCRIPT_MAX)) {
    const message = scriptLength ? `keep the script under ${SCRIPT_MAX} characters` : "write your script first";
    return res.status(400).json({ status: "error", message, code: "invalid" });
  }

  /*
   * Reference mode accepts exactly one combination of settings (see
   * REFERENCE_MODE) and answers anything else with an opaque 400 several
   * minutes into the queue. Pinning the settings here rather than passing
   * the user's picks through is what turns that into a clip; the frontend
   * locks the same pickers so the values shown match the values sent.
   */
  const multiView = parsedViews.length > 1;

  const video = resolveVideoModel(multiView ? REFERENCE_MODE.model : requestedModel);
  const { modelId, provider } = video;
  const seconds = multiView
    ? REFERENCE_MODE.durationSeconds
    : video.durations
      ? nearest(durationSeconds, video.durations)
      : clampDuration(durationSeconds);
  const pickedResolution = multiView
    ? REFERENCE_MODE.resolution
    : oneOf(resolution, video.resolutions, video.resolutions.includes(DEFAULT_RESOLUTION) ? DEFAULT_RESOLUTION : video.resolutions[0]);
  const pickedAspect = multiView ? REFERENCE_MODE.aspectRatio : oneOf(aspectRatio, ASPECT_RATIOS, DEFAULT_ASPECT_RATIO);

  return queueGeneration(req, res, {
    type: IMAGE_TO_VIDEO_JOB,
    tool: "image_to_video",
    request: {
      provider,
      /*
       * Composite on purpose. The duration estimator samples past runs by
       * `(type, request.model)`, and a 4-second clip and a 15-second one are
       * not the same job — averaging them would make short clips look stuck
       * and long ones look finished long before they are. A multi-view run
       * goes through Veo's reference path rather than first-frame, so it is
       * sampled separately for the same reason.
       */
      model: `${modelId}:${pickedResolution}:${seconds}s${multiView ? `:${parsedViews.length}views` : ""}`,
      modelId,
      modelLabel: video.label,
      quality: pickedResolution,
      durationSeconds: seconds,
      aspectRatio: pickedAspect,
    },
    payload: {
      /** First view stays under `image` so anything reading one still keeps working. */
      image: parsedViews[0],
      images: parsedViews,
      /*
       * Which angle each view is, when the client said — sliced alongside the
       * views so a dropped seventh angle cannot shift the labels out of step
       * with the photographs they name.
       */
      viewLabels: readViewLabels(viewLabels, parsedViews.length),
      description: description || null,
      camera: scripted ? SCRIPT_CAMERA : oneOf(camera, CAMERA_STYLES.map((style) => style.id), CAMERA_STYLES[0].id),
      mood: scripted ? null : oneOf(mood, MOOD_STYLES.map((style) => style.id), MOOD_STYLES[0].id),
      aspectRatio: pickedAspect,
      resolution: pickedResolution,
      durationSeconds: seconds,
      requestedModel: modelId,
      provider,
      conversationId: conversationId || null,
    },
    preview,
    message: `queued a ${seconds}s ${pickedResolution} video on ${video.label}${
      multiView ? ` from ${parsedViews.length} views` : ""
    }`,
  });
});

module.exports = router;
