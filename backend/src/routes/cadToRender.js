const express = require("express");
const mongoose = require("mongoose");
const { requireAuth, requirePermission } = require("../middleware/auth");
const { rateLimit } = require("../middleware/rateLimit");
const { resolveProviderModel, loadTenantOrThrow } = require("../aiRouting");
const { CAD_TO_RENDER_JOB } = require("../jobs/cadToRender");
const { CAD_CATEGORIES } = require("../prompts/cadToRender");
const { readerFor, readDetails } = require("../services/cadDetails");
const Generation = require("../models/generation");
const { queueGeneration, parseImages, readRefinement } = require("./queueGeneration");

/** Corel / CAD to Render: a CAD sheet, the kind of piece on it, and the views wanted, one image each. */

const router = express.Router();
router.use(requireAuth, requirePermission("tool.cad_to_render.run"));

/** Sheets of one piece that go to the model together. The page offers the same. */
const MAX_SHEETS = 4;
const MAX_DETAILS = 2000;

/**
 * Reads the stone counts, prongs and named features off the sheets, for the
 * jeweller to correct before rendering. Free to them, so held to a sensible
 * number an hour. Not queued: it takes under a minute, and a reload only means
 * reading again.
 */
router.post("/read", rateLimit({ windowMs: 60 * 60_000, max: 60, key: (req) => String(req.dbUser._id) }), async (req, res) => {
  const sheets = parseImages(req.body?.images).slice(0, MAX_SHEETS);
  if (!sheets.length) return res.status(400).json({ status: "error", message: "Add your CAD drawing first", code: "invalid" });
  try {
    const call = readerFor(await loadTenantOrThrow(req.dbUser));
    res.json({ status: "success", ...(await readDetails({ sheets, call })) });
  } catch (err) {
    console.error("cad-to-render read failed:", err.message);
    res.status(502).json({ status: "error", message: "Could not read the drawing. Type the stone counts yourself.", code: "read_failed" });
  }
});

router.post("/", async (req, res) => {
  const body = req.body || {};
  const invalid = (message) => res.status(400).json({ status: "error", message, code: "invalid" });
  const { provider, model, modelLabel, quality } = resolveProviderModel(body.model, body.quality);
  const shared = { provider, model, modelLabel, quality };

  if (body.refineImage || body.instruction) {
    // The sheet itself, picked in the chat: as an edit it would come back as the same drawing.
    if (body.refineSource === "input") {
      return invalid("Pick one of the rendered photos to change. To render the drawing again, start a new render.");
    }
    const refinement = readRefinement(body);
    if (!refinement) return invalid("Could not read the photo to change. Please try again.");
    // The list this chat's photos were made to, so a change of metal doesn't change the stones.
    const first = mongoose.isValidObjectId(body.conversationId)
      ? await Generation.findOne({ conversationId: body.conversationId, userId: req.dbUser._id, "request.params.details": { $gt: "" } })
          .select("request.params.details")
          .lean()
      : null;
    return queueGeneration(req, res, {
      type: CAD_TO_RENDER_JOB,
      tool: "cad_to_render",
      preview: body.preview,
      request: { ...shared, isRefinement: true, instruction: body.instruction, referenceCount: refinement.references.length },
      payload: { ...refinement, details: first?.request?.params?.details },
      message: `queued a CAD render refinement on ${modelLabel}`,
    });
  }

  const sheets = parseImages(body.images).slice(0, MAX_SHEETS);
  if (!sheets.length) return invalid("Add your CAD drawing first");

  if (!Object.hasOwn(CAD_CATEGORIES, String(body.category))) return invalid("Pick what kind of piece it is");
  const { category } = body;
  const asked = Array.isArray(body.views) ? body.views : [];
  const views = CAD_CATEGORIES[category].views.filter((view) => asked.includes(view.id));
  if (!views.length) return invalid("Pick at least one view");

  const viewIds = views.map((view) => view.id);
  const labels = views.map((view) => view.label).join(", ");
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) : "";
  const details = typeof body.details === "string" ? body.details.trim().slice(0, MAX_DETAILS) : "";

  return queueGeneration(req, res, {
    type: CAD_TO_RENDER_JOB,
    tool: "cad_to_render",
    preview: body.preview,
    // One image per view, and priced as that many.
    request: { ...shared, isRefinement: false, category, views: viewIds, count: views.length },
    payload: {
      isRefinement: false,
      requestedModel: body.model,
      requestedQuality: body.quality,
      category,
      views: viewIds,
      count: views.length,
      notes,
      details,
      aspectRatio: "1:1",
      // Matches the opening line the page shows for the run.
      userPrompt: `Render views: ${labels}${notes ? ` — ${notes}` : ""}`,
      sourceImages: sheets,
      conversationId: body.conversationId || null,
    },
    message: `queued ${category} CAD renders (${labels}) on ${modelLabel}`,
  });
});

module.exports = router;
