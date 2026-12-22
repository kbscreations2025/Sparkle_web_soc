const mongoose = require("mongoose");

/**
 * One update a super admin sent, as it sits for one person — a row per
 * recipient so each can read it (and clear it) on their own, without the
 * others' state changing.
 */
const notificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: "Tenant", default: null },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    body: { type: String, required: true, trim: true, maxlength: 4000 },
    /** The same text with its formatting, cleaned by services/updateHtml.js. None on older updates. */
    html: { type: String, default: null, maxlength: 20000 },
    /** Paths of the pages the update is about, e.g. "/cleaning/studio". */
    pages: { type: [String], default: [] },
    /** Screenshots of the change, marks already drawn in. Public URLs. */
    images: { type: [String], default: [] },
    sentBy: { type: String, default: null },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

notificationSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", notificationSchema);
