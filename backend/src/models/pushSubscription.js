const mongoose = require("mongoose");

/**
 * One browser that said yes to system notifications. The endpoint is the
 * browser's own address at its push service, so it belongs to whoever turned
 * notifications on there last.
 */
const pushSubscriptionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

module.exports = mongoose.model("PushSubscription", pushSubscriptionSchema);
