const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { handle } = require("./_shared");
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
      notifications: rows.map((row) => ({ id: row._id, title: row.title, body: row.body, pages: row.pages ?? [], images: row.images ?? [], createdAt: row.createdAt, read: Boolean(row.readAt) })),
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

module.exports = router;
