const mongoose = require("mongoose");

/**
 * A Live Lookbook template: a page an admin made, kept for everyone in their
 * organization to start from.
 *
 * It is a copy, not a link. The admin's own lookbook keeps changing and keeps
 * its link; the template is a frozen design with every picture taken out
 * (services/lookbookTemplates.js), so no client photo or contact detail of the
 * admin's travels to the people who start from it.
 */
const lookbookTemplateSchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: "Tenant", required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    createdByName: { type: String, default: "", maxlength: 200 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: "", trim: true, maxlength: 300 },
    /** The page, pictures removed. Same shape as a lookbook's `design`. */
    design: { type: mongoose.Schema.Types.Mixed, required: true },
    /** The lookbook it was made from, for the admin's reference only. */
    sourceLookbookId: { type: mongoose.Schema.Types.ObjectId, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "lookbook_templates" }
);

lookbookTemplateSchema.index({ tenantId: 1, deletedAt: 1, _id: -1 });

module.exports = mongoose.model("LookbookTemplate", lookbookTemplateSchema);
