const mongoose = require("mongoose");

/**
 * One thing a visitor did on a published Live Lookbook: opened it, tapped a link or button, zoomed
 * a photo, or used a contact button. Written by the public page (services/lookbookAnalytics.js),
 * read only by the page's owner.
 *
 * `visitorId` is a random id the visitor's browser makes and keeps, so repeat visits are counted as
 * one person; it says nothing about who they are. The address and the device details are taken
 * from the request itself, never from the page's script.
 *
 * Kept for EVENT_RETENTION_DAYS, then removed by the database (a TTL index): visitors' addresses
 * are personal data and are not kept longer than the owner could use them.
 */

const EVENT_TYPES = ["view", "click", "zoom", "contact"];
const EVENT_RETENTION_DAYS = 400;

const lookbookEventSchema = new mongoose.Schema(
  {
    lookbookId: { type: mongoose.Schema.Types.ObjectId, ref: "Lookbook", required: true },
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: "Tenant", required: true },
    type: { type: String, enum: EVENT_TYPES, required: true },
    visitorId: { type: String, required: true, maxlength: 64 },

    /** Which card, and what was tapped (its words), for clicks. */
    cardId: { type: String, default: "", maxlength: 40 },
    cardType: { type: String, default: "", maxlength: 24 },
    label: { type: String, default: "", maxlength: 120 },

    /** What the request itself says about the visitor. */
    ip: { type: String, default: "", maxlength: 64 },
    country: { type: String, default: "", maxlength: 8 },
    region: { type: String, default: "", maxlength: 80 },
    city: { type: String, default: "", maxlength: 80 },
    device: { type: String, default: "", maxlength: 16 },
    browser: { type: String, default: "", maxlength: 24 },
    os: { type: String, default: "", maxlength: 24 },
    language: { type: String, default: "", maxlength: 16 },
    referrer: { type: String, default: "", maxlength: 200 },
    screen: { type: String, default: "", maxlength: 16 },

    createdAt: { type: Date, default: Date.now },
  },
  { collection: "lookbook_events", versionKey: false }
);

// "This page's events, newest first" is every read the owner makes.
lookbookEventSchema.index({ lookbookId: 1, createdAt: -1 });
lookbookEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: EVENT_RETENTION_DAYS * 24 * 3600 });

module.exports = mongoose.model("LookbookEvent", lookbookEventSchema);
module.exports.EVENT_TYPES = EVENT_TYPES;
module.exports.EVENT_RETENTION_DAYS = EVENT_RETENTION_DAYS;
