const http = require("http");
const express = require("express");
const cors = require("cors");
const compression = require("compression");
const cookieParser = require("cookie-parser");
const { multipartBody } = require("./middleware/inlineImages");
const config = require("./config");
const { connectDb } = require("./db");
const authRoutes = require("./routes/auth");
const adminRoutes = require("./routes/admin");
const adminPricingRoutes = require("./routes/adminPricing");
const adminUsageRoutes = require("./routes/adminUsage");
const notificationRoutes = require("./routes/notifications");
const cleaningRoutes = require("./routes/cleaning");
const chatToEditRoutes = require("./routes/chatToEdit");
const textToImageRoutes = require("./routes/textToImage");
const sketchToolRoutes = require("./routes/sketchTools");
const lifestyleRoutes = require("./routes/lifestyle");
const imageToTextRoutes = require("./routes/imageToText");
const imageToVideoRoutes = require("./routes/imageToVideo");
const marketingKitRoutes = require("./routes/marketingKit");
const productBackgroundRoutes = require("./routes/productBackground");
const productViewsRoutes = require("./routes/productViews");
const cadToRenderRoutes = require("./routes/cadToRender");
const replacementRoutes = require("./routes/replacement");
const lexiconRoutes = require("./routes/lexicon");
const trendRoutes = require("./routes/trends");
const historyRoutes = require("./routes/history");
const libraryRoutes = require("./routes/library");
const jobRoutes = require("./routes/jobs");
const auditLogRoutes = require("./routes/auditLog");
const creditRoutes = require("./routes/credits");
const orgMemberRoutes = require("./routes/orgMembers");
const lookbookRoutes = require("./routes/lookbooks");
const publicLookbookRoutes = require("./routes/publicLookbooks");
const { initSocket } = require("./socket");
const { startQueueEventsBridge, closeQueue } = require("./queue");
const { closeRedisConnections, isRedisReady } = require("./redis");
const { startMemoryLog } = require("./memoryLog");

startMemoryLog("api");

const app = express();

// So `req.ip` is the real client address, not a reverse proxy's, for the
// audit log (and anything else that ever wants it). Render puts two hops in
// front of this process: Cloudflare, then its own load balancer. Trusting only
// one recorded Cloudflare's address for everyone; trusting an arbitrary chain
// would let a caller invent theirs.
app.set("trust proxy", 2);

// `maxAge` lets the browser remember a CORS preflight for two hours (Chrome's
// ceiling) instead of its default five seconds. Every POST and DELETE from
// the frontend needs one, and without this each was an extra round trip:
// roughly a third of a second on a phone connection.
app.use(cors({ origin: config.frontendOrigin, credentials: true, maxAge: 2 * 60 * 60 }));
// Gzip for every compressible response. History's JSON repeats four long R2
// links per item, so a page shrinks to a fraction of its size, which matters
// most on a slow connection. Images and video are already compressed, and
// the middleware skips them by content type.
app.use(compression());
// A visitor's page events are a few short strings, sent with no sign-in: they get their own tiny
// limit ahead of the general one, so nobody can make the API read 25 MB of JSON for free.
app.use("/api/public/lookbooks/:slug/events", express.json({ limit: "8kb" }));
app.use(express.json({ limit: config.jsonBodyLimit }));
// Uploads sent as binary file parts rather than base64 inside JSON; handed on
// to the routes in the same shape as before. See middleware/inlineImages.js.
app.use(multipartBody);
app.use(cookieParser());

// Reports Redis too: the API answers fine without it, but every queued
// generation would fail, so a green health check that ignored it would be
// telling the truth about the wrong thing.
app.get("/health", (req, res) => res.json({ status: "ok", redis: isRedisReady() ? "ready" : "unavailable" }));
app.use("/api/auth", authRoutes);
// Mounted ahead of adminRoutes: both live under /api/admin, and the pricing
// router owns the /pricing subtree entirely.
app.use("/api/admin/pricing", adminPricingRoutes);
app.use("/api/admin/usage", adminUsageRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/cleaning", cleaningRoutes);
app.use("/api/chat-to-edit", chatToEditRoutes);
app.use("/api/text-to-image", textToImageRoutes);
// Both Live Lookbook routers go ahead of the sketch tools' router below. That
// one is mounted on all of /api and applies requireAuth to every request
// passing through it, so anything mounted after it is behind a login. The
// public page read must not be, and the builder's routes would otherwise
// check the session twice.
app.use("/api/public/lookbooks", publicLookbookRoutes);
app.use("/api/lookbooks", lookbookRoutes);
// One router for the three sketch tools — each owns a path under it.
app.use("/api", sketchToolRoutes);
app.use("/api/lifestyle", lifestyleRoutes);
app.use("/api/image-to-text", imageToTextRoutes);
app.use("/api/image-to-video", imageToVideoRoutes);
// One router for Marketing Kit's three surfaces — Brand Story, Affinity and
// Campaign Kit — plus the saved kits they write.
app.use("/api/marketing-kit", marketingKitRoutes);
app.use("/api/product-background", productBackgroundRoutes);
// Cards on Image Cleaning — they run under that tool's grant and pricing.
app.use("/api/product-views", productViewsRoutes);
app.use("/api/replacement", replacementRoutes);
app.use("/api/cad-to-render", cadToRenderRoutes);
app.use("/api/lexicon", lexiconRoutes);
app.use("/api/trends", trendRoutes);
app.use("/api/history", historyRoutes);
// Every upload box's "pick from your library" — earlier uploads and results.
app.use("/api/library", libraryRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/audit-log", auditLogRoutes);
app.use("/api/credits", creditRoutes);
app.use("/api/org/members", orgMemberRoutes);

/**
 * Last stop for anything a route didn't handle itself.
 *
 * Without this, Express answers an oversized body with an HTML stack trace,
 * which the frontend then fails to parse as JSON and reports as "could not
 * reach the server" — hiding the real cause. Everything here answers in the
 * same `{ status, message, code }` envelope the routes use.
 */
// eslint-disable-next-line no-unused-vars -- Express identifies error handlers by arity; `next` must stay.
app.use((err, req, res, next) => {
  // Thrown by body-parser before any route runs, so no route can catch it.
  if (err.type === "entity.too.large") {
    return res.status(413).json({
      status: "error",
      message: `That request is larger than the ${config.jsonBodyLimit} limit. Try fewer or smaller images.`,
      code: "payload_too_large",
    });
  }

  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ status: "error", message: "malformed JSON body", code: "invalid_json" });
  }

  console.error("unhandled error:", err);
  res.status(500).json({ status: "error", message: "something went wrong" });
});

const httpServer = http.createServer(app);
initSocket(httpServer);

// Job state reaches the browser from here, not from the worker: this is the
// process holding the websockets, and BullMQ's event stream lets it watch work
// happening in a process that has none. See queue.js.
startQueueEventsBridge();

// In development the worker shares this process so `npm run dev` stays one
// command. In production it is its own service (`npm run worker`) so a slow
// generation can never occupy the process that has to answer HTTP.
let worker;
if (config.queue.runInProcess) {
  worker = require("./worker").startWorker();
}

// Fail fast rather than accepting requests that would all 500 on the first query.
connectDb()
  .then(() => {
    httpServer.listen(config.port, () => {
      console.log(`Backend listening on http://localhost:${config.port}`);
    });
  })
  .catch((err) => {
    console.error("Startup failed:", err.message);
    process.exit(1);
  });

/**
 * Stop taking new work, let what is in flight finish, then let go of Redis.
 * Without this a redeploy drops in-progress generations, which reappear later
 * as duplicates once their queue locks expire.
 */
async function shutdown(signal) {
  console.log(`${signal} — shutting down…`);
  httpServer.close();
  try {
    if (worker) await worker.close();
    await closeQueue();
    await closeRedisConnections();
  } catch (err) {
    console.error("shutdown error:", err.message);
  }
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
