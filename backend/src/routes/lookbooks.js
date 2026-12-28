const express = require("express");
const { requireAuth, requireAnyPermission } = require("../middleware/auth");
const { DesignError } = require("../services/lookbookDesign");
const lookbooks = require("../services/lookbooks");
const analytics = require("../services/lookbookAnalytics");
const { hasPermission } = require("../permissions");
const { logRequestAudit } = require("../auditLog");
const templates = require("../services/lookbookTemplates");

/**
 * Live Lookbook's builder: the owner's own pages, as plain REST. Each page is
 * an editable document, not a queued run, and costs no credits.
 *
 * Its own grant, `tool.live_lookbook.run`, or Marketing Kit's. Live Lookbook
 * grew out of the marketing tools, and everyone who already makes kits can
 * build a page for them without waiting on an admin. Someone with neither
 * gets nothing. The public read is a separate router (publicLookbooks.js).
 */
const LOOKBOOK_GRANTS = ["tool.live_lookbook.run", "tool.marketing_kit.run"];

/** Making or removing a template is for the organization's admins. The role is a label, so it is checked here, where it is acted on. */
function requireOrgAdmin(req, res, next) {
  if (req.dbUser?.role === "admin") return next();
  return res.status(403).json({ status: "error", code: "forbidden", message: "Only an admin can manage templates." });
}

const router = express.Router();
router.use(requireAuth, requireAnyPermission(LOOKBOOK_GRANTS));

/**
 * Express 4 doesn't catch a rejected handler, so every route goes through
 * here, which answers in the usual `{ status, message, code }` shape.
 */
const run = (fn) => (req, res) => {
  fn(req, res).catch((err) => {
    if (err instanceof lookbooks.LookbookError) {
      return res.status(err.status).json({ status: "error", code: err.code, message: err.message, ...err.extra });
    }
    if (err instanceof DesignError) {
      const status = err.code === "design_too_large" ? 413 : 400;
      return res.status(status).json({ status: "error", code: err.code, message: err.message });
    }
    console.error(`[lookbook] ${req.method} ${req.originalUrl} failed:`, err);
    return res.status(500).json({ status: "error", code: "server_error", message: "Something went wrong. Please try again." });
  });
};

router.get(
  "/",
  run(async (req, res) => {
    const team = req.query.scope === "team";
    res.json({
      status: "success",
      lookbooks: await lookbooks.listLookbooks({ dbUser: req.dbUser, team }),
      canReadTeam: hasPermission(req.dbUser, "result.read.others"),
    });
  })
);

router.post(
  "/",
  run(async (req, res) => {
    const lookbook = await lookbooks.createLookbook({ dbUser: req.dbUser, title: req.body?.title, design: req.body?.design });
    res.status(201).json({ status: "success", lookbook });
  })
);

/** Is this link name free? Asked as the person types, so it reads and never claims. */
/** Who opened this page and what they did, for its owner: `?days=7|30|90|365&tz=Asia/Kolkata`. */
router.get(
  "/:id/analytics",
  run(async (req, res) => {
    const summary = await analytics.summarize({ dbUser: req.dbUser, id: req.params.id, days: Number(req.query.days), timeZone: req.query.tz });
    if (!summary) return res.status(404).json({ status: "error", code: "not_found", message: "That lookbook could not be found" });
    res.json({ status: "success", analytics: summary });
  })
);

/** A colleague's page, read-only, drafts included — the Team view's preview. */
router.get(
  "/:id/preview",
  run(async (req, res) => {
    res.json({ status: "success", lookbook: await lookbooks.previewLookbook({ dbUser: req.dbUser, id: req.params.id }) });
  })
);

/** One visitor's own trail on this page. */
router.get(
  "/:id/analytics/visitors/:visitorId",
  run(async (req, res) => {
    const events = await analytics.visitorTimeline({ dbUser: req.dbUser, id: req.params.id, visitorId: req.params.visitorId });
    if (!events) return res.status(404).json({ status: "error", code: "not_found", message: "That lookbook could not be found" });
    res.json({ status: "success", events });
  })
);

router.get(
  "/slug-check",
  run(async (req, res) => {
    const result = await lookbooks.checkSlug({ slug: req.query.slug, lookbookId: req.query.id || null });
    res.json({ status: "success", ...result });
  })
);

/** The person's Image to Video results, for the Turntable card. */
router.get(
  "/videos",
  run(async (req, res) => {
    res.json({ status: "success", ...(await lookbooks.listVideos({ dbUser: req.dbUser, before: req.query.before, limit: req.query.limit })) });
  })
);

/** Templates made by the organization's admins: everyone with the tool may start from one. */
router.get(
  "/templates",
  run(async (req, res) => {
    res.json({ status: "success", templates: await templates.listTemplates({ dbUser: req.dbUser }) });
  })
);

/** Admin only: turn one of the admin's own lookbooks into a template (pictures removed). */
router.post(
  "/templates",
  requireOrgAdmin,
  run(async (req, res) => {
    const template = await templates.createTemplate({
      dbUser: req.dbUser,
      lookbookId: req.body?.lookbookId,
      name: req.body?.name,
      description: req.body?.description,
    });
    res.status(201).json({ status: "success", template });
  })
);

router.delete(
  "/templates/:id",
  requireOrgAdmin,
  run(async (req, res) => {
    res.json({ status: "success", ...(await templates.deleteTemplate({ dbUser: req.dbUser, id: req.params.id })) });
  })
);

router.get(
  "/:id",
  run(async (req, res) => {
    res.json({ status: "success", lookbook: await lookbooks.getLookbook({ dbUser: req.dbUser, id: req.params.id }) });
  })
);

/** The builder's autosave: `{ title?, design? (a JSON string), revision }`. */
router.patch(
  "/:id",
  run(async (req, res) => {
    const lookbook = await lookbooks.saveLookbook({ dbUser: req.dbUser, id: req.params.id, changes: req.body || {} });
    res.json({ status: "success", lookbook });
  })
);

router.post(
  "/:id/slug",
  run(async (req, res) => {
    const result = await lookbooks.renameSlug({ dbUser: req.dbUser, id: req.params.id, slug: req.body?.slug });
    res.json({ status: "success", ...result });
  })
);

/** `{ pin?, expiresAt? }`: who the public link opens for. Null takes one away. */
router.post(
  "/:id/access",
  run(async (req, res) => {
    const { pin, expiresAt } = req.body || {};
    res.json({ status: "success", lookbook: await lookbooks.setAccess({ dbUser: req.dbUser, id: req.params.id, pin, expiresAt }) });
  })
);

router.post(
  "/:id/publish",
  run(async (req, res) => {
    res.json({ status: "success", lookbook: await lookbooks.publishLookbook({ dbUser: req.dbUser, id: req.params.id }) });
  })
);

router.post(
  "/:id/unpublish",
  run(async (req, res) => {
    const lookbook = await lookbooks.unpublishLookbook({ dbUser: req.dbUser, id: req.params.id });
    // An admin taking down a colleague's page is worth a row; unpublishing your own is just using the app.
    if (!lookbook.mine) {
      logRequestAudit(req, {
        tenantId: req.dbUser.tenantId,
        action: "lookbook.unpublished",
        status: "success",
        targetType: "lookbook",
        targetId: lookbook.id,
        message: `unpublished ${lookbook.ownerName || "a colleague"}'s lookbook "${lookbook.title}" (/l/${lookbook.slug})`,
        metadata: { slug: lookbook.slug, owner: lookbook.ownerName },
      });
    }
    res.json({ status: "success", lookbook });
  })
);

router.post(
  "/:id/duplicate",
  run(async (req, res) => {
    const lookbook = await lookbooks.duplicateLookbook({ dbUser: req.dbUser, id: req.params.id });
    res.status(201).json({ status: "success", lookbook });
  })
);

/** One photo or clip from the person's device: `{ file }`, sent as a multipart file part. */
router.post(
  "/:id/media",
  run(async (req, res) => {
    const media = await lookbooks.uploadMedia({ dbUser: req.dbUser, id: req.params.id, file: req.body?.file });
    res.status(201).json({ status: "success", media });
  })
);

router.delete(
  "/:id",
  run(async (req, res) => {
    res.json({ status: "success", ...(await lookbooks.deleteLookbook({ dbUser: req.dbUser, id: req.params.id })) });
  })
);

module.exports = router;
module.exports.LOOKBOOK_GRANTS = LOOKBOOK_GRANTS;
