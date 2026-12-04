const mongoose = require("mongoose");
const Lookbook = require("../models/lookbook");
const LookbookTemplate = require("../models/lookbookTemplate");
const { parseDesign } = require("./lookbookDesign");
const { LookbookError } = require("./lookbooks");

/**
 * Templates for Live Lookbook. An organization admin turns one of their pages
 * into a template; everyone in that organization can then start a lookbook
 * from it. Scoped to the organization, never shared across tenants.
 */

const MAX_TEMPLATES = 60;

const isPlainObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isMedia = (value) => isPlainObject(value) && (value.kind === "image" || value.kind === "video");

/**
 * The design with everything personal to its maker taken out:
 *   · every picture and clip becomes an empty slot, which the builder and the
 *     template card draw as a quiet stand-in,
 *   · the logo and brand name go, the Stories card's own name with them,
 *   · contact buttons keep their label but lose the number, address or message,
 *     so a client of someone else's page never lands on the admin's WhatsApp.
 * Words, layout, fonts, colours and animation stay: that is the design.
 */
function stripDesign(design) {
  const walk = (value) => {
    if (Array.isArray(value)) return value.map(walk);
    if (!isPlainObject(value)) return value;
    const out = {};
    for (const [key, child] of Object.entries(value)) out[key] = isMedia(child) ? null : walk(child);
    return out;
  };

  const stripped = walk(design);
  stripped.theme = { ...(stripped.theme || {}), logo: null, brandName: "" };
  stripped.cards = (stripped.cards || []).map((card) =>
    card.type === "contact"
      ? { ...card, buttons: (card.buttons || []).map((button) => ({ ...button, value: "", message: "" })) }
      : card.type === "stories"
        ? { ...card, name: "" }
        : card
  );
  stripped.meta = { title: "", description: "" };
  return stripped;
}

function toTemplate(doc) {
  return {
    id: String(doc._id),
    name: doc.name,
    description: doc.description || "",
    design: doc.design,
    createdByName: doc.createdByName || "",
    createdAt: doc.createdAt,
  };
}

async function listTemplates({ dbUser }) {
  const rows = await LookbookTemplate.find({ tenantId: dbUser.tenantId, deletedAt: null })
    .sort({ _id: -1 })
    .limit(MAX_TEMPLATES)
    .lean();
  return rows.map(toTemplate);
}

async function createTemplate({ dbUser, lookbookId, name, description }) {
  if (!mongoose.Types.ObjectId.isValid(lookbookId)) throw new LookbookError(404, "not_found", "That lookbook could not be found");
  const source = await Lookbook.findOne({ _id: lookbookId, tenantId: dbUser.tenantId, userId: dbUser._id, deletedAt: null });
  if (!source?.design) throw new LookbookError(404, "not_found", "That lookbook could not be found");

  const title = (typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 120) : "") || source.title;
  const existing = await LookbookTemplate.countDocuments({ tenantId: dbUser.tenantId, deletedAt: null });
  if (existing >= MAX_TEMPLATES) {
    throw new LookbookError(400, "too_many", "Your organization has reached its template limit. Delete one first.");
  }

  // Through parseDesign again, so a template holds exactly what a saved page may.
  const design = parseDesign(JSON.stringify(stripDesign(JSON.parse(JSON.stringify(source.design)))));
  const doc = await LookbookTemplate.create({
    tenantId: dbUser.tenantId,
    createdBy: dbUser._id,
    createdByName: dbUser.name || dbUser.email || "",
    name: title,
    description: typeof description === "string" ? description.trim().slice(0, 300) : "",
    design,
    sourceLookbookId: source._id,
  });
  return toTemplate(doc);
}

async function deleteTemplate({ dbUser, id }) {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new LookbookError(404, "not_found", "That template could not be found");
  const doc = await LookbookTemplate.findOneAndUpdate(
    { _id: id, tenantId: dbUser.tenantId, deletedAt: null },
    { $set: { deletedAt: new Date() } }
  );
  if (!doc) throw new LookbookError(404, "not_found", "That template could not be found");
  return { id: String(doc._id), deleted: true };
}

module.exports = { listTemplates, createTemplate, deleteTemplate, stripDesign };
