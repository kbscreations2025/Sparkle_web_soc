const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { handle, bad } = require("./_shared");
const push = require("../services/push");
const PushSubscription = require("../models/pushSubscription");
const Notification = require("../models/notification");

const router = express.Router();
router.use(requireAuth);

// My updates, newest first, with how many are still unread. A super admin
// has no member row, so they simply have none.
router.get(
  "/",
  handle(async (req, res) => {
    const userId = req.dbUser?._id;
    if (!userId) return res.json({ status: "success", notifications: [], unread: 0 });

    const [rows, unread] = await Promise.all([
      Notification.find({ userId }).sort({ createdAt: -1 }).limit(30).lean(),
      Notification.countDocuments({ userId, readAt: null }),
    ]);
    res.json({
      status: "success",
      unread,
      notifications: rows.map((row) => ({ id: row._id, title: row.title, body: row.body, html: row.html ?? undefined, pages: row.pages ?? [], images: row.images ?? [], createdAt: row.createdAt, read: Boolean(row.readAt) })),
    });
  })
);

// Marks everything of mine read.
router.post(
  "/read",
  handle(async (req, res) => {
    if (req.dbUser?._id) await Notification.updateMany({ userId: req.dbUser._id, readAt: null }, { readAt: new Date() });
    res.json({ status: "success" });
  })
);

// What a browser needs to turn system notifications on; null until the server has its keys.
router.get("/push", (req, res) => res.json({ status: "success", publicKey: push.configured() ? process.env.VAPID_PUBLIC_KEY : null }));

// Turns system notifications on for this browser.
router.post(
  "/push",
  handle(async (req, res) => {
    const { endpoint, keys } = req.body || {};
    if (!req.dbUser?._id) return bad(res, "only organization members get updates");
    const isKey = (value) => typeof value === "string" && /^[\w-]{16,128}=*$/.test(value);
    if (!push.isPushEndpoint(endpoint) || !isKey(keys?.p256dh) || !isKey(keys?.auth)) return bad(res, "this browser's notifications aren't supported");
    await PushSubscription.updateOne({ endpoint }, { userId: req.dbUser._id, keys: { p256dh: keys.p256dh, auth: keys.auth } }, { upsert: true });
    res.json({ status: "success" });
  })
);

// Turns them off again. By endpoint alone, a long secret only that browser
// knows, so whoever signs in next can clear the last person's.
router.post(
  "/push/remove",
  handle(async (req, res) => {
    if (typeof req.body?.endpoint !== "string") return bad(res, "endpoint is required");
    await PushSubscription.deleteOne({ endpoint: req.body.endpoint });
    res.json({ status: "success" });
  })
);

module.exports = router;
