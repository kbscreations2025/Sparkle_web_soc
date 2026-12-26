const express = require("express");
const config = require("../config");
const { requireAuth, requireSuperAdmin } = require("../middleware/auth");
const { handle, bad, isId } = require("./_shared");
const Tenant = require("../models/tenant");
const { usageReport } = require("../services/usage");

const router = express.Router();

// Everyone's spend, and what the providers charge for it: super admins only.
router.use(requireAuth, requireSuperAdmin);

const isDay = (value) => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)));

router.get(
  "/",
  handle(async (req, res) => {
    const { from, to, organizationId } = req.query;
    if (!isDay(from) || !isDay(to)) return bad(res, "dates must be YYYY-MM-DD");
    if (organizationId && !isId(organizationId)) return bad(res, "invalid organization id");

    const [people, organizations] = await Promise.all([
      usageReport({ from, to, tenantId: organizationId }),
      Tenant.find({ deletedAt: null }).select("name").sort({ name: 1 }).lean(),
    ]);
    res.json({
      status: "success",
      people,
      organizations: organizations.map((org) => ({ id: String(org._id), name: org.name })),
      usdToInr: config.usdToInr,
    });
  })
);

module.exports = router;
