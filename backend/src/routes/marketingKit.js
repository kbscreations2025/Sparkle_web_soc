const express = require("express");
const { requireAuth, requirePermission } = require("../middleware/auth");
const { resolveProviderModel } = require("../aiRouting");
const { parseDataUri } = require("../generationService");
const { queueGeneration, parseImages, refinementPayload } = require("./queueGeneration");
const { resolveBaseModel, modelPayload } = require("./baseModel");
const { bad, notFound } = require("./_shared");
const { clean, oneLine } = require("../text");
const {
  KIT_MODEL,
  BRAND_STORY_JOB,
  AFFINITY_JOB,
  COLLECTION_STORY_JOB,
  CAMPAIGN_KIT_JOB,
  FESTIVE_POSTER_JOB,
  CHARM_STORY_JOB,
  ON_MODEL_JOB,
} = require("../jobs/marketingKit");
const { ASPECT_RATIOS } = require("../prompts/textToImage");
const { CHARM_METAL_IDS } = require("../prompts/charmStory");
const { ON_MODEL_PIECE_TYPES, ON_MODEL_ARRANGEMENTS, ON_MODEL_TONES } = require("../prompts/onModel");
const { BRAND_STORY_TONES, BRAND_STORY_LENGTHS } = require("../prompts/marketingKit");
const { FESTIVE_EVENT_IDS, POSTER_FONT_IDS, eventLabel } = require("../prompts/festivePoster");
const { clampCount } = require("../jobs/generationRunner");
const { MARKETING_KIT_TYPES } = require("../models/marketingKit");
const Generation = require("../models/generation");
const { PRESENTATION_JOB, PRESENTATION_EDIT_JOB, PRESENTATION_REDESIGN_JOB } = require("../jobs/presentation");
const kits = require("../services/marketingKits");

const router = express.Router();

router.use(requireAuth, requirePermission("tool.marketing_kit.run"));

/** How every run that writes words is queued: on the one model that writes kits, which nobody picks. */
const WRITER = { provider: "gemini", model: KIT_MODEL.modelId, modelLabel: KIT_MODEL.modelLabel };

/** Eight pieces is where the model's attention — and its token budget — runs out. */
const MAX_AFFINITY_ITEMS = 8;
/**
 * Collection Story splits its pieces into categories, each read as its own
 * small set, so it carries more in one run — and the body limit, not the
 * model, is what bounds it (sheet pages travel as compressed JPEGs) — so
 * there is no count cap here.
 */
const MAX_COLLECTION_ITEMS = Infinity;

/*
 * ── Brand Story ─────────────────────────────────────────────────────────────
 */

router.post("/brand-story", async (req, res) => {
  const { images, sheetImages, preview, conversationId } = req.body || {};
  // Unknown or absent choices fall back to the original voice and length
  // rather than refusing — they only ever shape the wording.
  const tone = Object.hasOwn(BRAND_STORY_TONES, req.body?.tone) ? req.body.tone : "classic";
  const length = Object.hasOwn(BRAND_STORY_LENGTHS, req.body?.length) ? req.body.length : "medium";

  const parsedImages = parseImages(images);
  if (parsedImages.length === 0) return bad(res, "at least one photo is required");

  return queueGeneration(req, res, {
    type: BRAND_STORY_JOB,
    tool: "marketing_kit",
    request: { ...WRITER, kind: "brand_story", imageCount: parsedImages.length, tone, length },
    payload: {
      images: parsedImages,
      sheetImages: parseImages(sheetImages),
      conversationId: conversationId || null,
      tone,
      length,
    },
    preview,
    message: "queued a Brand Story narrative",
  });
});

/*
 * ── Affinity ────────────────────────────────────────────────────────────────
 */

/*
 * Collection Story is Affinity under its own name: the same request, its own
 * job type and kit kind (see jobs/marketingKit.js).
 */
router.post("/affinity", (req, res) => queueAffinityRun(req, res, { type: AFFINITY_JOB, kind: "affinity", name: "Affinity deck" }));
router.post("/collection-story", (req, res) =>
  queueAffinityRun(req, res, { type: COLLECTION_STORY_JOB, kind: "collection_story", name: "Collection Story" })
);

async function queueAffinityRun(req, res, { type, kind, name }) {
  const { items, preview, conversationId } = req.body || {};
  const max = kind === "collection_story" ? MAX_COLLECTION_ITEMS : MAX_AFFINITY_ITEMS;

  if (!Array.isArray(items) || items.length === 0) return bad(res, "no pieces provided");
  if (items.length > max) {
    return res.status(400).json({
      status: "error",
      message: `upload at most ${max} pieces at a time`,
      code: "too_many_items",
    });
  }

  const categories = kind === "collection_story" ? readCategories(req.body?.categories, items.length) : [];
  if (categories === null) return bad(res, "every piece must be in at least one category");

  // Parsed here so the worker never re-parses a data URI, and so a piece
  // whose photo isn't really an image is rejected before anything is queued.
  const parsedItems = items.map((item) => ({
    image: parseDataUri(item?.image) || null,
    sheetImages: parseImages(item?.sheetImages),
    sheetExcelText: Array.isArray(item?.sheetExcelText) ? item.sheetExcelText.filter((text) => typeof text === "string") : [],
  }));

  if (parsedItems.every((item) => !item.image)) return bad(res, "each piece needs a photo");

  return queueGeneration(req, res, {
    type,
    tool: "marketing_kit",
    request: {
      ...WRITER,
      kind,
      itemCount: parsedItems.length,
      withSheets: parsedItems.filter((item) => item.sheetImages.length || item.sheetExcelText.length).length,
      ...(categories.length ? { categoryCount: categories.length } : {}),
    },
    payload: { items: parsedItems, categories, conversationId: conversationId || null },
    preview,
    message: `queued a ${name} (${parsedItems.length} piece${parsedItems.length > 1 ? "s" : ""})`,
  });
}

/**
 * Collection Story's groups, checked: each `{ label, pieceIndexes, coverIndex }`
 * names pieces by their position in `items`, every piece is in at least one
 * group (and may be in several), and a group's cover is one of its own pieces. Empty or absent means
 * "one group". Null when the groups don't add up.
 */
function readCategories(value, itemCount) {
  if (!Array.isArray(value) || value.length === 0) return [];
  const seen = new Set();
  const categories = [];

  for (const entry of value.slice(0, itemCount)) {
    const pieceIndexes = (Array.isArray(entry?.pieceIndexes) ? entry.pieceIndexes : [])
      .map(Number)
      .filter((index) => Number.isInteger(index) && index >= 0 && index < itemCount);
    if (pieceIndexes.length === 0) continue;
    // A piece may sit in more than one group; it just has to be in at least one.
    for (const index of pieceIndexes) seen.add(index);
    const cover = Number(entry.coverIndex);
    categories.push({
      // The person's grouping name — a hint for the model, which writes the real one.
      label: clean(entry.label, 100),
      pieceIndexes,
      coverIndex: pieceIndexes.includes(cover) ? cover : pieceIndexes[0],
    });
  }

  if (seen.size !== itemCount) return null;
  // One group is just the plain deck — no category covers needed.
  return categories.length > 1 ? categories : [];
}

/*
 * ── Picture runs ────────────────────────────────────────────────────────────
 * What Campaign Kit, Festive Poster, Charm Shots and Styled on Model share.
 * `name` is the tool in the audit log; `request` and `payload` are what it
 * adds to the fields they all queue.
 */

/** Retouching one picture edits it and costs one image, rather than making another whole kit. */
function queueRetouch(req, res, { type, name, request, payload }) {
  const { provider, model, modelLabel, quality } = resolveProviderModel(req.body.model, req.body.quality);
  const parsed = parseDataUri(req.body.refineImage);
  if (!parsed) return bad(res, "refine image must be a data URI");

  return queueGeneration(req, res, {
    type,
    tool: "marketing_kit",
    request: { provider, model, modelLabel, quality, ...request, isRefinement: true, conversationId: req.body.conversationId || null },
    payload: { ...refinementPayload(req.body, parsed), ...payload },
    message: `queued a ${name} retouch on ${modelLabel}`,
  });
}

/**
 * A first run: `count` images of the same pieces, each charged on its own.
 * `opening` is how the chat's first message starts, before the person's brief.
 * (Campaign Kit, always the same four shots, queues its own.)
 */
function queueShots(req, res, { type, name, request, payload, pieces, options, count, opening }) {
  const { model: requestedModel, quality: requestedQuality, conversationId, preview } = req.body;
  const { provider, model, modelLabel, quality } = resolveProviderModel(requestedModel, requestedQuality);

  return queueGeneration(req, res, {
    type,
    tool: "marketing_kit",
    preview,
    request: {
      provider,
      model,
      modelLabel,
      quality,
      ...request,
      isRefinement: false,
      jewelryCount: pieces.length,
      aspect: options.aspect,
      count,
      conversationId: conversationId || null,
    },
    payload: {
      isRefinement: false,
      sourceImages: pieces,
      ...payload,
      options,
      count,
      defaultCount: 1,
      // The frame shape itself, not only the words — see gemini generateImage.
      aspectRatio: ASPECT_RATIOS[options.aspect],
      userPrompt: `${opening}${options.description ? ` — ${options.description}` : ""}`,
      requestedModel,
      requestedQuality,
      conversationId: conversationId || null,
    },
    message: `queued ${name} (${count} image${count > 1 ? "s" : ""}) on ${modelLabel}`,
  });
}

/*
 * ── Campaign Kit ────────────────────────────────────────────────────────────
 */

router.post("/campaign", async (req, res) => {
  const {
    modelImage,
    modelId,
    jewelryImages,
    description,
    boxStyles,
    poses,
    studioProps,
    aspect,
    model: requestedModel,
    quality: requestedQuality,
    refineImage,
    instruction,
    shotLabel,
    conversationId,
  } = req.body || {};

  if (refineImage && instruction) {
    // Whether a person is in the shot is read off its label: see prompts/campaignKit.js.
    const shot = { shotLabel: shotLabel || null };
    return queueRetouch(req, res, { type: CAMPAIGN_KIT_JOB, name: "Campaign Kit", request: { kind: "campaign", ...shot }, payload: shot });
  }

  const jewelryList = parseImages(jewelryImages);
  if (jewelryList.length === 0) return bad(res, "at least one jewellery photo is required");

  const { baseModel, error } = await resolveBaseModel({ dbUser: req.dbUser, modelId, modelImage, missing: "choose a model for the lifestyle shots" });
  if (error) return bad(res, error.message);

  const { provider, model, modelLabel, quality } = resolveProviderModel(requestedModel, requestedQuality);
  const options = {
    description: description || "",
    aspect: aspect || "square",
    boxStyles: asIdList(boxStyles),
    poses: asIdList(poses),
    studioProps: asIdList(studioProps),
  };

  return queueGeneration(req, res, {
    type: CAMPAIGN_KIT_JOB,
    tool: "marketing_kit",
    request: {
      provider,
      model,
      modelLabel,
      quality,
      kind: "campaign",
      isRefinement: false,
      jewelryCount: jewelryList.length,
      aspect: options.aspect,
      conversationId: conversationId || null,
    },
    payload: {
      isRefinement: false,
      // The pieces, plus the model by reference (read when the job runs) — or,
      // for an upload still saving to the library, its photo first, which is
      // what the shot builder splits on (see jobs/marketingKit.js).
      ...modelPayload(baseModel, jewelryList),
      sourceRoles: baseModel.ref
        ? jewelryList.map(() => "reference")
        : ["model", ...jewelryList.map(() => "reference")],
      options,
      userPrompt: description || null,
      requestedModel,
      requestedQuality,
      conversationId: conversationId || null,
    },
    message: `queued a Campaign Kit (4 shots) on ${modelLabel}`,
  });
});

/*
 * ── Festive Poster ──────────────────────────────────────────────────────────
 */

/** Six is where every piece can still be seen clearly in one frame. */
const MAX_FESTIVE_PIECES = 6;
/** Each variation is a separately charged image. */
const MAX_FESTIVE_VARIATIONS = 4;

/** The poster's words and title font, cleaned — or null for a poster with no text. */
function readPosterText(value) {
  // Asked for with every line left empty is still a poster with text: the
  // model writes the words itself (see textBlock in prompts/festivePoster.js).
  if (!value || value.enabled === false) return null;
  return {
    headline: oneLine(value.headline, 60),
    subtitle: oneLine(value.subtitle, 60),
    tagline: oneLine(value.tagline, 90),
    font: POSTER_FONT_IDS.includes(value.font) ? value.font : "surprise",
    placement: ["left", "center", "right"].includes(value.placement) ? value.placement : "center",
  };
}

router.post("/festive", async (req, res) => {
  const { jewelryImages, event, customEvent, description, aspect, count, refineImage, instruction } = req.body || {};

  if (refineImage && instruction) {
    return queueRetouch(req, res, { type: FESTIVE_POSTER_JOB, name: "Poster", request: { kind: "festive" } });
  }

  const pieces = parseImages(jewelryImages);
  if (pieces.length === 0) return bad(res, "add at least one jewellery photo");
  if (pieces.length > MAX_FESTIVE_PIECES) {
    return res.status(400).json({
      status: "error",
      message: `use at most ${MAX_FESTIVE_PIECES} pieces in one poster`,
      code: "too_many_items",
    });
  }

  const custom = clean(customEvent, 200);
  if (!custom && !FESTIVE_EVENT_IDS.includes(event)) return bad(res, "choose an event, or type your own");

  const options = {
    eventId: custom ? null : event,
    customEvent: custom || null,
    description: typeof description === "string" ? description.slice(0, 1000) : "",
    aspect: Object.hasOwn(ASPECT_RATIOS, aspect) ? aspect : "square",
    text: readPosterText(req.body?.text),
  };
  const poster = `${eventLabel(options)} poster`;

  return queueShots(req, res, {
    type: FESTIVE_POSTER_JOB,
    name: `a ${poster}`,
    request: { kind: "festive", event: eventLabel(options) },
    pieces,
    options,
    count: Math.min(MAX_FESTIVE_VARIATIONS, clampCount(count, 1)),
    opening: poster,
  });
});

/*
 * ── Charm Shots ─────────────────────────────────────────────────────────────
 * Separate charm photos → all the charms on one chain, photographed in a
 * different aesthetic scene per image; as many images as the person asks for,
 * and a written brief, when given, sets the scene.
 */

/** Each image is a separately charged generation — the runner's own ceiling. */
const MAX_CHARM_IMAGES = 8;

/**
 * The number of charms varies run to run, so there is no real cap — this only
 * guards the request size (each charm travels as a data URI).
 */
const MAX_CHARMS = 30;

router.post("/charms", async (req, res) => {
  const { charmImages, metal, description, aspect, count, refineImage, instruction } = req.body || {};
  // `mode` is what the queue rail and toasts reopen the run by (frontend lib/nav.ts workspacePathFor).
  const tool = { type: CHARM_STORY_JOB, name: "Charm Shots", request: { kind: "charms", mode: "charms" } };

  if (refineImage && instruction) return queueRetouch(req, res, tool);

  const pieces = parseImages(charmImages);
  if (pieces.length === 0) return bad(res, "add at least one charm photo");
  if (pieces.length > MAX_CHARMS) {
    return res.status(400).json({ status: "error", message: `use at most ${MAX_CHARMS} charms`, code: "too_many_items" });
  }

  const options = {
    metal: CHARM_METAL_IDS.includes(metal) ? metal : "match",
    // The brief, when written, sets the scene (see sceneBlock in prompts/charmStory.js).
    description: oneLine(description, 1000),
    aspect: Object.hasOwn(ASPECT_RATIOS, aspect) ? aspect : "portrait",
  };

  return queueShots(req, res, {
    ...tool,
    pieces,
    options,
    count: Math.min(MAX_CHARM_IMAGES, clampCount(count, 1)),
    opening: `Charm Shots — ${pieces.length} charm${pieces.length > 1 ? "s" : ""} on one chain`,
  });
});

/*
 * ── Styled on Model ─────────────────────────────────────────────────────────
 * Any mix of pieces — a set, pendants to layer, rings and bracelets to stack,
 * a charm collection, or one piece — worn together by one model in cinematic
 * editorial shots, as many as the person asks for.
 */

/** Past twelve, one frame can no longer show every piece at its real size. */
const MAX_ON_MODEL_PIECES = 12;
/** Each image is a separately charged generation — the runner's own ceiling. */
const MAX_ON_MODEL_IMAGES = 8;

router.post("/on-model", async (req, res) => {
  const {
    jewelryImages,
    types,
    arrangement,
    tone,
    description,
    aspect,
    count,
    // Optional: a model from the library (or a just-uploaded photo) to wear the
    // pieces. Without one, the model is created in the shot, as before.
    modelId,
    modelImage,
    refineImage,
    instruction,
  } = req.body || {};
  const tool = { type: ON_MODEL_JOB, name: "Styled on Model", request: { kind: "on_model", mode: "on_model" } };

  if (refineImage && instruction) return queueRetouch(req, res, tool);

  const pieces = parseImages(jewelryImages);
  if (pieces.length === 0) return bad(res, "add at least one jewellery photo");
  if (pieces.length > MAX_ON_MODEL_PIECES) {
    return res.status(400).json({
      status: "error",
      message: `use at most ${MAX_ON_MODEL_PIECES} pieces in one look`,
      code: "too_many_items",
    });
  }

  const options = {
    // Index-aligned with the photos; an unknown type is left to the photo.
    types: pieces.map((_, i) => (ON_MODEL_PIECE_TYPES.includes(types?.[i]) ? types[i] : "auto")),
    arrangement: ON_MODEL_ARRANGEMENTS.includes(arrangement) ? arrangement : "auto",
    tone: ON_MODEL_TONES.includes(tone) ? tone : "natural",
    // The brief, when written, leads (see sceneBlock in prompts/onModel.js).
    description: oneLine(description, 1000),
    aspect: Object.hasOwn(ASPECT_RATIOS, aspect) ? aspect : "portrait",
  };

  const { baseModel, error } = await resolveBaseModel({ dbUser: req.dbUser, modelId, modelImage });
  if (error) return bad(res, error.message);
  /*
   * Same shape as Campaign Kit: a library model by reference (read when the
   * job runs), or an upload still saving as the first source image —
   * `modelSource` says which, so the job knows what the first image is.
   */
  const modelFields = baseModel
    ? {
        ...modelPayload(baseModel, pieces),
        modelSource: baseModel.ref ? "library" : "upload",
        // The pieces keep the role they had before a model could be picked.
        ...(baseModel.ref ? {} : { sourceRoles: ["model", ...pieces.map(() => "uploaded")] }),
      }
    : { modelSource: null };

  return queueShots(req, res, {
    ...tool,
    payload: modelFields,
    pieces,
    options,
    count: Math.min(MAX_ON_MODEL_IMAGES, clampCount(count, 1)),
    opening: `Styled on Model — ${pieces.length} piece${pieces.length > 1 ? "s" : ""}`,
  });
});

/*
 * ── Presentation ────────────────────────────────────────────────────────────
 * Anything in — the browser has already read every file to text and pictures
 * (frontend lib/presentationFiles.ts) — a deck out, then edited by chat.
 */

const MAX_PRESENTATION_IMAGES = 30;
const MAX_PRESENTATION_SOURCES = 20;
const PRESENTATION_STYLES = ["auto", "luxury", "minimal", "corporate", "bold", "editorial"];
const PRESENTATION_LENGTHS = ["auto", "short", "medium", "long"];

router.post("/presentation", async (req, res) => {
  const { sources, images, preview, conversationId } = req.body || {};
  const brief = clean(req.body?.brief, 4000);
  const style = PRESENTATION_STYLES.includes(req.body?.style) ? req.body.style : "auto";
  const length = PRESENTATION_LENGTHS.includes(req.body?.length) ? req.body.length : "auto";

  const readSources = (Array.isArray(sources) ? sources : [])
    .slice(0, MAX_PRESENTATION_SOURCES)
    .map((source) => ({ name: clean(source?.name, 300) || "file", kind: clean(source?.kind, 40) || "File", text: clean(source?.text, 40_000) }))
    .filter((source) => source.text);
  // Each picture keeps the label it was read with ("price-list.xlsx · STYLE NO R-104") —
  // that label is how the model ties a photo to the row it sat on.
  const readImages = (Array.isArray(images) ? images : [])
    .slice(0, MAX_PRESENTATION_IMAGES)
    .map((image) => {
      const parsed = parseDataUri(image?.src);
      return parsed ? { ...parsed, label: clean(image?.label, 300) } : null;
    })
    .filter(Boolean);

  if (!readSources.length && !readImages.length && brief.length < 10) {
    return bad(res, "Add some files or pictures, or describe the presentation you want");
  }

  return queueGeneration(req, res, {
    type: PRESENTATION_JOB,
    tool: "marketing_kit",
    preview,
    request: {
      ...WRITER,
      kind: "presentation",
      sourceCount: readSources.length,
      // Not `imageCount`: the quote reads that as how many images a run
      // produces, and a deck is one writing run however many pictures it has.
      pictureCount: readImages.length,
      count: 1,
      style,
      length,
    },
    payload: { sources: readSources, images: readImages, brief, style, length, conversationId: conversationId || null },
    message: `queued a Presentation (${readSources.length} file${readSources.length === 1 ? "" : "s"}, ${readImages.length} picture${readImages.length === 1 ? "" : "s"})`,
  });
});

/*
 * "Redesign this PowerPoint": the browser has already laid the person's own
 * slides out in the house style, every word as written (frontend
 * lib/pptxRedesign.ts), so this only stores the result. No model runs and
 * nothing is charged.
 */
const MAX_REDESIGN_IMAGES = 250;
/** The slides as read from the file, kept so the deck can be laid out again: tens of KB for a long deck. */
const MAX_REDESIGN_SOURCE_BYTES = 2_000_000;

router.post("/presentation/redesign", async (req, res) => {
  const { images, design, outline, source } = req.body || {};
  const validDesign = design && design.version === 1 && Array.isArray(design.slides) && design.slides.length > 0;
  const validOutline = outline && Array.isArray(outline.slides) && outline.slides.length > 0;
  if (!validDesign || !validOutline) return bad(res, "That deck couldn't be read. Please try again.");
  // Optional: without it the deck still saves, it just can't be rearranged by description later.
  const validSource =
    source && typeof source === "object" && Array.isArray(source.slides) && JSON.stringify(source).length <= MAX_REDESIGN_SOURCE_BYTES;

  const list = Array.isArray(images) ? images : [];
  if (list.length > MAX_REDESIGN_IMAGES) {
    return res
      .status(400)
      .json({ status: "error", message: `A deck can carry up to ${MAX_REDESIGN_IMAGES} pictures.`, code: "too_many_images" });
  }
  // All or nothing: the design places pictures by position, so dropping one
  // unreadable picture would shift every picture after it onto the wrong card.
  const parsed = list.map((image) => {
    const inline = parseDataUri(image?.src);
    return inline && inline.mimeType.startsWith("image/") ? { ...inline, label: clean(image?.label, 300) } : null;
  });
  if (parsed.some((image) => !image)) {
    return res.status(400).json({ status: "error", message: "One of the pictures couldn't be read. Please try again.", code: "invalid_image" });
  }

  try {
    const kit = await kits.savePresentationRedesign({
      dbUser: req.dbUser,
      title: clean(req.body?.title, 300),
      fileName: clean(req.body?.fileName, 300),
      images: parsed,
      design,
      outline,
      text: clean(req.body?.text, 60_000),
      source: validSource ? source : null,
      instruction: clean(req.body?.instruction, 4000),
    });
    res.json({ status: "success", kit: { ...kit, isOwn: true } });
  } catch (err) {
    if (err.code === "design_too_large") return res.status(413).json({ status: "error", message: err.message, code: err.code });
    // Express 4 does not catch a rejected handler, so answer here rather than leave the request hanging.
    console.error("[marketing-kit] redesign save failed:", err);
    res.status(500).json({ status: "error", message: "Could not save the redesigned deck", code: "server_error" });
  }
});

/** The thread a deck was built in. Every later turn joins it, so History shows one conversation per deck rather than one per message. */
async function threadOf(kit) {
  const run = kit.generationId ? await Generation.findById(kit.generationId).select("conversationId").lean() : null;
  return run?.conversationId ? String(run.conversationId) : null;
}

/** The thread an edit sees — enough to resolve "that slide" or "undo it", not the whole history. */
const EDIT_HISTORY_MESSAGES = 8;
const recentMessages = (kit) => (kit.presentation.messages ?? []).slice(-EDIT_HISTORY_MESSAGES).map(({ role, text }) => ({ role, text }));

/*
 * A description of how a redesigned deck should be arranged ("slides 1, 2, 6,
 * 10 and 14 are concept slides; the pencil sketches are background drama"),
 * read by the model into a plan. Queued and charged like a chat edit. The
 * browser sends what it read the deck as (it has the reading code); the model
 * is shown the deck's own stored pictures, fetched by the job.
 */
const MAX_PLAN_SUMMARY_CHARS = 60_000;
const MAX_PLAN_CURRENT_BYTES = 20_000;

router.post("/presentation/redesign/plan", async (req, res) => {
  const instruction = clean(req.body?.instruction, 4000);
  if (!instruction) return bad(res, "Describe how the slides should be arranged");

  const kitId = String(req.body?.kitId || "");
  const kit = await kits.findOwnKit(req.dbUser, kitId)?.select("generationId presentation.images presentation.messages presentation.redesign").lean();
  if (!kit?.presentation?.redesign?.source) {
    return res.status(404).json({ status: "error", message: "That deck can't be rearranged by description", code: "not_found" });
  }

  const imageCount = kit.presentation.images?.length ?? 0;
  const pictures = (Array.isArray(req.body?.pictures) ? req.body.pictures : [])
    .slice(0, 1000)
    .map((picture) => ({ id: clean(picture?.id, 40), piece: Number(picture?.piece) }))
    .filter((picture) => picture.id && Number.isInteger(picture.piece) && picture.piece >= 0 && picture.piece < imageCount);
  const current = req.body?.current && typeof req.body.current === "object" ? req.body.current : {};
  if (JSON.stringify(current).length > MAX_PLAN_CURRENT_BYTES) return bad(res, "That deck couldn't be read. Please try again.");

  const conversationId = await threadOf(kit);

  return queueGeneration(req, res, {
    type: PRESENTATION_REDESIGN_JOB,
    tool: "marketing_kit",
    request: { ...WRITER, kind: "presentation", isRedesign: true, kitId, count: 1, conversationId },
    payload: {
      kitId,
      instruction,
      summary: clean(req.body?.summary, MAX_PLAN_SUMMARY_CHARS),
      current,
      pictures,
      history: recentMessages(kit),
      conversationId,
    },
    message: "queued a Presentation redesign",
  });
});

router.post("/presentation/edit", async (req, res) => {
  const instruction = clean(req.body?.instruction, 2000);
  if (!instruction) return bad(res, "Say what to change");

  // The stored outline, not one the client sends: it is what the last edit
  // wrote, and only the owner's own deck can be edited.
  const kitId = String(req.body?.kitId || "");
  const kit = await kits
    .findOwnKit(req.dbUser, kitId)
    ?.select("generationId presentation.outline presentation.images presentation.imageNotes presentation.messages")
    .lean();
  if (!kit?.presentation?.outline) {
    return res.status(404).json({ status: "error", message: "That presentation could not be found", code: "not_found" });
  }

  const imageCount = kit.presentation.images?.length ?? 0;
  const imageNotes = Array.from({ length: imageCount }, (_, n) => kit.presentation.imageNotes?.[n] || kit.presentation.images[n]?.fileName || "");

  const conversationId = req.body.conversationId ? String(req.body.conversationId) : await threadOf(kit);

  return queueGeneration(req, res, {
    type: PRESENTATION_EDIT_JOB,
    tool: "marketing_kit",
    request: { ...WRITER, kind: "presentation", isRefinement: true, kitId, conversationId },
    payload: {
      kitId,
      instruction,
      outline: kit.presentation.outline,
      imageNotes,
      history: recentMessages(kit),
      conversationId,
    },
    message: "queued a Presentation edit",
  });
});

/** At most two picks per option — one per shot in its pair. */
function asIdList(value) {
  return (Array.isArray(value) ? value : []).filter((id) => typeof id === "string").slice(0, 2);
}

/*
 * ── Setting codes ───────────────────────────────────────────────────────────
 * The table the catalog copy decodes sheet setting codes with, so the upload
 * preview can show a sheet's settings in the same words the deck will use.
 */
const SETTING_CODE_NAMES = Object.fromEntries(require("../prompts/settingCodes.json").map((entry) => [entry.code, entry.brief]));

router.get("/setting-codes", (req, res) => {
  // Static for the life of the process; let the browser keep it a day.
  res.set("Cache-Control", "private, max-age=86400");
  res.json({ status: "success", codes: SETTING_CODE_NAMES });
});

/*
 * ── Saved kits ──────────────────────────────────────────────────────────────
 * A kit is an editable document, not a queued run — plain REST.
 */

router.get("/kits", async (req, res) => {
  // Anything not on the list is ignored rather than refused — a stale
  // bookmark narrowing to a kind that no longer exists should show
  // everything, not an error.
  const kind = MARKETING_KIT_TYPES.includes(req.query.kind) ? req.query.kind : undefined;
  const result = await kits.listKits({
    dbUser: req.dbUser,
    kind,
    cursor: req.query.cursor,
    limit: req.query.limit,
    // `scope=team` is honoured only for someone who holds
    // `result.read.others`, so it is always safe to ask.
    scope: req.query.scope,
  });
  res.json({ status: "success", ...result });
});

router.get("/kits/:id", async (req, res) => {
  const kit = await kits.getKit({ dbUser: req.dbUser, id: req.params.id });
  if (!kit) return notFound(res, "kit");
  res.json({ status: "success", kit });
});

router.patch("/kits/:id", async (req, res) => {
  let kit;
  try {
    kit = await kits.updateKit({ dbUser: req.dbUser, id: req.params.id, changes: req.body || {} });
  } catch (err) {
    if (err.code === "design_too_large") return res.status(413).json({ status: "error", message: err.message, code: err.code });
    // Express 4 does not catch a rejected handler, so answer here rather than leave the request hanging.
    console.error("[marketing-kit] update failed:", err);
    return res.status(500).json({ status: "error", message: "Could not save that edit", code: "server_error" });
  }
  if (!kit) return notFound(res, "kit");
  res.json({ status: "success", kit });
});

router.delete("/kits/:id", async (req, res) => {
  const result = await kits.deleteKit({ dbUser: req.dbUser, id: req.params.id });
  if (!result) return notFound(res, "kit");
  res.json({ status: "success", ...result });
});

module.exports = router;
