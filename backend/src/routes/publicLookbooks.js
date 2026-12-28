const express = require("express");
const { rateLimit } = require("../middleware/rateLimit");
const lookbooks = require("../services/lookbooks");
const analytics = require("../services/lookbookAnalytics");

/**
 * The one way into a Live Lookbook without signing in: a published page by
 * its link name, read-only. Mounted on its own, ahead of every router that
 * applies requireAuth to the whole of /api (see server.js).
 *
 * Usually called by the frontend's server, which renders the page and keeps
 * each answer for a minute (frontend app/l/[slug]/page.tsx). A popular page
 * therefore costs one read a minute, not one per client.
 *
 * Two limits per address:
 *   · every read, generously. One address may be that frontend server,
 *     asking on behalf of everyone;
 *   · misses, much more tightly. Guessing at link names is all misses, and
 *     this is what makes it slow, without touching the reads of pages that
 *     exist.
 */
const router = express.Router();

const MINUTE = 60_000;
const MAX_MISSES = 60;

/** Wrong PINs: a few per visitor, and a cap per page for guesses spread over many addresses. */
const PIN_WINDOW = 15 * MINUTE;
const MAX_WRONG_PINS = 10;
const MAX_WRONG_PINS_PER_PAGE = 200;

router.use(rateLimit({ windowMs: MINUTE, max: 600, key: (req) => `read:${req.ip}` }));

/** key → { count, resetAt }, for misses and wrong PINs only: an address, or "pin:" and what was guessed at. */
const misses = new Map();

function tooManyMisses(key, max = MAX_MISSES) {
  const entry = misses.get(key);
  return Boolean(entry) && entry.resetAt > Date.now() && entry.count >= max;
}

function countMiss(key, windowMs = MINUTE) {
  const now = Date.now();
  if (misses.size > 50_000) misses.clear();
  let entry = misses.get(key);
  if (!entry || entry.resetAt <= now) misses.set(key, (entry = { count: 0, resetAt: now + windowMs }));
  entry.count += 1;
  return entry;
}

/**
 * What a visitor did on the page: opened it, tapped something. Called by the page's own script,
 * straight from the visitor's browser, so `req.ip` here is theirs. Its own, tighter limit per
 * address, and it always answers 204: the page has nothing to do with the answer, and a script
 * probing for link names learns nothing from it.
 */
router.post("/:slug/events", rateLimit({ windowMs: MINUTE, max: 120, key: (req) => `event:${req.ip}` }), async (req, res) => {
  try {
    await analytics.recordEvents({ slug: req.params.slug, body: req.body, request: { ip: req.ip, headers: req.headers } });
  } catch (err) {
    console.error("[lookbook] recording events failed:", err);
  }
  res.status(204).end();
});

router.get("/:slug", async (req, res) => {
  // Never kept by a shared cache: taking a page down has to work at once.
  res.set("Cache-Control", "no-store");
  if (tooManyMisses(req.ip)) {
    res.set("Retry-After", "60");
    return res.status(429).json({ status: "error", code: "rate_limited", message: "Too many requests. Try again in a moment." });
  }
  try {
    const result = await lookbooks.readPublished(req.params.slug);
    if (!result) {
      countMiss(req.ip);
      return res.status(404).json({ status: "error", code: "not_found", message: "This page isn't available." });
    }
    if (result.redirect) return res.json({ status: "redirect", slug: result.redirect });
    if (result.locked) return res.json({ status: "locked", expiresAt: result.expiresAt });
    return res.json({ status: "success", lookbook: result.lookbook });
  } catch (err) {
    console.error("[lookbook] public read failed:", err);
    return res.status(500).json({ status: "error", message: "Something went wrong. Try again in a moment." });
  }
});

/** The page behind a PIN: `{ pin }`, sent from the visitor's own browser, so guesses are counted against them. */
router.post("/:slug/unlock", async (req, res) => {
  res.set("Cache-Control", "no-store");
  // One spelling per page, or "Bridal" and "bridal" would each get their own guesses.
  const page = `pin:${lookbooks.normalizeSlug(req.params.slug.slice(0, 200))}`;
  const visitor = `${page}:${req.ip}`;
  if (tooManyMisses(visitor, MAX_WRONG_PINS) || tooManyMisses(page, MAX_WRONG_PINS_PER_PAGE)) {
    res.set("Retry-After", String(PIN_WINDOW / 1000));
    return res.status(429).json({ status: "error", code: "rate_limited", message: "Too many wrong PINs. Try again in 15 minutes." });
  }
  // Counted before it is checked, so a burst of guesses at once can't get past the limit; a right one is taken back.
  const counted = [visitor, page].map((key) => countMiss(key, PIN_WINDOW));
  const takeBack = () => counted.forEach((entry) => (entry.count -= 1));
  try {
    const result = await lookbooks.readPublished(req.params.slug, String(req.body?.pin ?? "").slice(0, 20));
    if (result?.wrongPin) return res.status(403).json({ status: "error", code: "wrong_pin", message: "That PIN isn't right." });
    takeBack();
    if (result?.lookbook) return res.json({ status: "success", lookbook: result.lookbook });
    countMiss(req.ip);
    return res.status(404).json({ status: "error", code: "not_found", message: "This page isn't available any more." });
  } catch (err) {
    takeBack();
    console.error("[lookbook] unlock failed:", err);
    return res.status(500).json({ status: "error", message: "Something went wrong. Try again in a moment." });
  }
});

module.exports = router;
