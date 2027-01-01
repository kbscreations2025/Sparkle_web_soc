const mongoose = require("mongoose");
const express = require("express");
const { Readable } = require("stream");
const { requireAuth, requirePermission } = require("../middleware/auth");
const { hasPermission, reachFilter } = require("../permissions");
const Generation = require("../models/generation");
const Asset = require("../models/asset");
const Conversation = require("../models/conversation");
const { designNoPattern, readDetails, publicDetails } = require("../details");
const { correctTerms } = require("../services/promptVocabulary");
const { GENERATION_TOOLS, CLEANING_SUBTOOLS, toPublicAsset } = require("../generations");
const { deleteObject } = require("../storage/r2");
const { smallKeyFor } = require("../storage/smallCopy");
const { webKeyFor } = require("../services/lookbookPhotos");
const { isOwnPublicUrl } = require("../storage/ownUrl");
const { logRequestAudit } = require("../auditLog");
const { lookAfter } = require("../prompts/chatToEdit");
const { emitToTenant } = require("../socket");
const { bad } = require("./_shared");

const router = express.Router();

// The own-bucket check that guards both fetching routes below lives in storage/ownUrl.js.

/**
 * Strips anything that would let a filename escape the browser's downloads
 * folder or break the header it travels in — separators, quotes, control
 * characters — and keeps it to a sane length.
 */
function safeFilename(name, fallback) {
  const cleaned = String(name || "")
    // eslint-disable-next-line no-control-regex -- control characters are exactly what must not reach a header
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .trim()
    // After trimming, not before — otherwise "  ..name" keeps its dots and
    // lands as a hidden file.
    .replace(/^\.+/, "")
    .slice(0, 120);
  return cleaned || fallback;
}

const notFound = (res) => res.status(404).json({ status: "error", message: "not found", code: "not_found" });
const loadFailed = (res) => res.status(502).json({ status: "error", message: "could not load image", code: "fetch_failed" });

/**
 * Fetches a caller-supplied url for the two routes below, but only one in
 * this app's own bucket — see `isOwnPublicUrl`. Answers for them and returns
 * null when the url isn't ours (400) or the bucket can't serve it (502).
 */
async function fetchOwnImage(res, url, label) {
  if (!isOwnPublicUrl(url)) {
    bad(res, "invalid url");
    return null;
  }

  let upstream;
  try {
    upstream = await fetch(url);
  } catch (err) {
    console.error(`${label}: could not reach R2:`, err.message);
  }
  if (!upstream?.ok) {
    loadFailed(res);
    return null;
  }
  return upstream;
}

/**
 * Streams one stored image back as a file attachment.
 *
 * The reason this exists rather than the browser downloading from R2
 * directly: an anchor's `download` attribute is ignored cross-origin, so
 * `<a href="https://…r2.dev/…" download>` navigates to the image instead of
 * saving it — which is what a click on the download button used to do. Coming
 * from our own origin with `Content-Disposition: attachment`, the browser
 * saves it, and the filename we choose survives.
 *
 * Deliberately registered before the `result.read.own` middleware below and
 * behind `requireAuth` alone: a tool page's own freshly generated result is
 * downloadable by whoever just made it, whether or not they also hold the
 * History permission. It grants no reach either, since these objects sit in a
 * public bucket that anyone holding the URL can already fetch unauthenticated
 * — this route only changes which headers come back.
 *
 * Streamed rather than buffered: these are full-resolution originals of
 * several megabytes, and holding one in memory per concurrent download is a
 * needless way to run a small instance out of heap.
 */
router.get("/download", requireAuth, async (req, res) => {
  const upstream = await fetchOwnImage(res, req.query.url, "download");
  if (!upstream) return;
  if (!upstream.body) return loadFailed(res);

  const filename = safeFilename(req.query.filename, "sparkle-image.jpg");
  res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/octet-stream");
  const length = upstream.headers.get("content-length");
  if (length) res.setHeader("Content-Length", length);
  // Both forms: the quoted one for older clients, the RFC 5987 one so a name
  // with non-ASCII characters in it still arrives intact.
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${filename.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  // CORS hides every response header from script by default, so without this
  // a caller fetching the blob cannot read back the name it was given.
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");

  Readable.fromWeb(upstream.body).pipe(res).on("error", (err) => {
    console.error("download: stream failed:", err.message);
    res.destroy();
  });
});

router.use(requireAuth, requirePermission("result.read.own"));

const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 60;

/**
 * How many threads one design-number search may match. A prefix as short as
 * "R" could match most of an organization's labelled work, and the grid only
 * ever needs enough to page through — a search that broad is refined, not
 * scrolled.
 */
const MAX_DESIGN_MATCHES = 2000;

/**
 * The changes text the Cleaning pages fill in for you — today's, and the one
 * used before the "remove stamps" box existed (the most common prompt in the
 * library). A run sent with it untouched says nothing about that photo, and
 * would otherwise match every search for "white", "sharp" or "shadow", so it
 * is left out of word searches. Any edit to it, however small, makes the run
 * searchable again. Keep in step with DEFAULT_CLEANING_NOTES in the
 * frontend's CleaningWorkspace.
 */
const PREFILLED_PROMPTS = [
  "High resolution image with white background And diamond make it Sharp & diamond yellow tone remove & metal more shine & add Shadow",
  "High resolution image with white background And diamond make it Sharp & diamond yellow tone remove & metal more shine & make it stamp remove & add Shadow",
];

/** Words too common in a request to narrow anything down; dropped unless they are all that was typed. */
const FILLER_WORDS = new Set(["a", "an", "and", "the", "it", "is", "of", "to", "in", "on", "for", "with", "make", "please", "&"]);
const MAX_SEARCH_WORDS = 8;
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * What the History search box matches, as a filter to add to the grid's own
 * query — so reach, filters and paging are unchanged. A result matches when
 * either:
 *  - its thread's design number contains what was typed, compared in the
 *    stored stripped, upper-case form ("r-12" finds "R1203") — see
 *    designNoPattern; or
 *  - what the person typed for the run (a Cleaning changes box, a Chat to
 *    Edit instruction, a Text to Image prompt…) contains every word, in any
 *    order. Each word matches the start of a word, so a half-typed "cent"
 *    already finds "center", and a plural finds its singular too.
 *
 * Matched directly on the stored text rather than through a text index: the
 * library is a few thousand runs, where this answers in milliseconds, and a
 * text index matches whole words only — no results until a word is finished.
 * Worth revisiting with an index (or Atlas Search) past a few hundred
 * thousand runs.
 *
 * A misspelt word is searched as the closest word the library actually uses
 * ("diamnd" as "diamond" — see services/promptVocabulary.js), and the
 * corrected search is handed back so the page can say so. `exact` turns that
 * off, for "search for what I typed instead".
 */
async function searchClause(raw, tenantId, { exact = false } = {}) {
  const text = String(raw ?? "").trim().slice(0, 100);
  if (!text) return { filter: null, corrected: null };
  const branches = [];

  const designPattern = designNoPattern(text);
  if (designPattern) {
    // Letters and digits only, so safe inside the pattern as is.
    const matches = await Conversation.find({
      tenantId,
      deletedAt: null,
      "details.designNoKey": { $regex: designPattern },
    })
      .select("_id")
      .limit(MAX_DESIGN_MATCHES)
      .lean();
    if (matches.length) branches.push({ conversationId: { $in: matches.map((row) => row._id) } });
  }

  const words = text
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
    .filter(Boolean);
  const meaningful = words.filter((word) => !FILLER_WORDS.has(word));
  let terms = [...new Set(meaningful.length ? meaningful : words)].slice(0, MAX_SEARCH_WORDS);

  let corrected = null;
  if (terms.length && !exact) {
    const fixed = await correctTerms(tenantId, terms);
    if (fixed.some((term, i) => term !== terms[i])) {
      const swap = new Map(terms.map((term, i) => [term, fixed[i]]));
      // The search as typed, with only the misspelt words replaced.
      corrected = text
        .split(/\s+/)
        .map((word) => swap.get(word.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")) ?? word)
        .join(" ");
      terms = fixed;
    }
  }

  if (terms.length) {
    branches.push({
      $and: [
        { "request.userPrompt": { $nin: PREFILLED_PROMPTS } },
        ...terms.map((term) => {
          // "stamps" and "stamp" both match "stamp", "stamps", "stamped".
          const stem = term.length > 4 ? term.replace(/(es|s)$/, "") : term;
          return { "request.userPrompt": { $regex: `(^|[^a-z0-9])${escapeRegex(stem)}`, $options: "i" } };
        }),
      ],
    });
  }

  // Something was typed but nothing can match it: an empty result, not the whole grid.
  return { filter: branches.length ? { $or: branches } : { _id: null }, corrected };
}

/**
 * Each item's design number, from its conversation — the one place it is
 * stored, so editing it later changes every turn of the thread at once.
 * One query for the whole page, however many tiles are on it.
 */
async function attachDetails(items) {
  const ids = [...new Set(items.map((item) => item.conversationId).filter(Boolean))];
  if (!ids.length) return items;
  const conversations = await Conversation.find({ _id: { $in: ids } }).select("details").lean();
  const byId = new Map(conversations.map((row) => [String(row._id), publicDetails(row.details)]));
  return items.map((item) => ({ ...item, designNo: byId.get(item.conversationId)?.designNo ?? null }));
}

/**
 * Re-fetches a past result as a data URI, for a tool page that's resuming a
 * conversation: the stage can display an R2 URL directly, but the cleaning
 * and chat-to-edit routes only ever accept a data URI as the image to edit,
 * and the browser can't fetch R2 cross-origin itself. Restricted to this
 * app's own R2 public prefix — a fetch proxy with no allowlist would let any
 * signed-in user make this server request an arbitrary URL.
 */
router.get("/image-data", async (req, res) => {
  const upstream = await fetchOwnImage(res, req.query.url, "image-data");
  if (!upstream) return;

  const buffer = Buffer.from(await upstream.arrayBuffer());
  const mimeType = upstream.headers.get("content-type") || "image/jpeg";
  res.json({ status: "success", dataUri: `data:${mimeType};base64,${buffer.toString("base64")}` });
});

/** The prompt a run was sent is most of its size, and no History screen shows it. */
const WITHOUT_PROMPT = "-request.finalPrompt";

/** The finished runs within the caller's reach — see `reachFilter`. */
function buildScopeFilter(dbUser, wantsTeam) {
  return { ...reachFilter(dbUser, wantsTeam), status: "completed" };
}

/**
 * The flat "all generated images" list the History page renders as a grid.
 * `scope=team` widens it from the caller's own work to their tenant's, as far
 * as their `dataScope` allows — see `buildScopeFilter`.
 *
 * Paginated by `createdAt` rather than skip/limit: a skip count drifts as new
 * generations land while someone is scrolling, a `before` cursor doesn't.
 */
router.get("/", async (req, res) => {
  // `designNo` is the search's older name, still accepted from a page loaded before the rename.
  const { tool, member, before, after, scope, from, to, q, designNo } = req.query;
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || DEFAULT_LIMIT, 1), MAX_LIMIT);

  const query = buildScopeFilter(req.dbUser, scope === "team");

  /*
   * A run that wrote a Marketing Kit belongs to the Kits tab and is never
   * shown in this grid. Excluded here rather than by the page, because a
   * page of results the grid then throws away is a page the reader has to
   * scroll past nothing to get beyond.
   */
  query["request.params.kitId"] = null;

  /*
   * Repeatable: ?tool=a&tool=b, which is what the page's checkbox list sends.
   *
   * Image Cleaning's own cards — Shank Retouch, Views Generator, Jewellery
   * Swap — are tools of their own here (CLEANING_SUBTOOLS): each matches the
   * cleaning runs made on that card, and "cleaning" then means the rest, so
   * every run sits under exactly one name. An `$and`, so it can't clash with
   * the `$or` the type filter below may set.
   */
  if (tool) {
    const tools = (Array.isArray(tool) ? tool : [tool]).filter((value) => value !== "all");
    if (tools.some((value) => !GENERATION_TOOLS.includes(value) && !CLEANING_SUBTOOLS[value])) {
      return bad(res, "unknown tool");
    }
    const cardModes = Object.values(CLEANING_SUBTOOLS);
    const clauses = tools.map((value) =>
      CLEANING_SUBTOOLS[value]
        ? { tool: "cleaning", "request.params.mode": CLEANING_SUBTOOLS[value] }
        : value === "cleaning"
          ? { tool: "cleaning", "request.params.mode": { $nin: cardModes } }
          : { tool: value }
    );
    if (clauses.length) query.$and = [...(query.$and ?? []), clauses.length === 1 ? clauses[0] : { $or: clauses }];
  }

  /*
   * By the name stored on the generation, which is what the page filters by
   * and what the dropdown lists. It is a snapshot taken when the run
   * happened, so a renamed person keeps their old rows under the old name —
   * true of the label in the grid too, so the two agree.
   */
  if (member) {
    const members = Array.isArray(member) ? member : [member];
    if (members.length) query.userName = { $in: members };
  }

  // The resolution a run was asked for — the badge on every tile.
  if (req.query.quality) {
    const qualities = Array.isArray(req.query.quality) ? req.query.quality : [req.query.quality];
    if (qualities.length) query["request.params.quality"] = { $in: qualities };
  }

  /*
   * What the run produced, which is not the same question as which tool made
   * it: Image to Video is the only video tool, but a text answer comes from
   * several and a picture from most.
   *
   * "text" is the awkward one — it is the absence of assets rather than a
   * value on them, so it is matched as an empty output list with something
   * written instead. Asking for it alongside a media type is therefore an
   * `$or` rather than one clause.
   */
  if (req.query.type) {
    const types = (Array.isArray(req.query.type) ? req.query.type : [req.query.type]).filter((value) =>
      ["image", "video", "text"].includes(value)
    );

    const clauses = [];
    if (types.includes("video")) {
      clauses.push({ "response.outputAssets": { $elemMatch: { type: "video" } } });
    }
    if (types.includes("image")) {
      /*
       * Missing counts as an image.
       *
       * `type` carries a schema default of "image", but a default is applied
       * when a document is written, not to documents already stored — every
       * asset snapshot written before Image to Video existed has no `type`
       * key at all. Matching on the value alone quietly hid all of them,
       * which is most of the library.
       */
      clauses.push({
        "response.outputAssets": { $elemMatch: { $or: [{ type: "image" }, { type: { $exists: false } }] } },
      });
    }
    if (types.includes("text")) {
      clauses.push({ "response.outputAssets": { $size: 0 }, "response.text": { $nin: [null, ""] } });
    }

    if (clauses.length === 1) Object.assign(query, clauses[0]);
    else if (clauses.length > 1) query.$or = clauses;
  }

  // The search box: design number or the words of what was asked for — see searchClause.
  const search = typeof q === "string" ? q : typeof designNo === "string" ? designNo : "";
  const { filter: searchFilter, corrected } = await searchClause(search, req.dbUser.tenantId, {
    exact: req.query.exact === "1",
  });
  if (searchFilter) query.$and = [...(query.$and ?? []), searchFilter];

  if (before) {
    const cursor = new Date(before);
    if (Number.isNaN(cursor.getTime())) return bad(res, "invalid cursor");
    query.createdAt = { ...query.createdAt, $lt: cursor };
  }

  /*
   * The other direction: only what is newer than the page's newest tile.
   * Asked for when a `history:changed` ping says a colleague finished
   * something — the page fetches just the new rows, through this same scoped
   * query, rather than reloading everything it already shows.
   */
  if (after) {
    const cursor = new Date(after);
    if (Number.isNaN(cursor.getTime())) return bad(res, "invalid cursor");
    query.createdAt = { ...query.createdAt, $gt: cursor };
  }

  /*
   * The date range, merged into whatever `createdAt` already carries — the
   * cursor above, and `dataScope.notBefore` from the scope filter. All three
   * constrain the same field, so they combine rather than overwrite.
   */
  const fromDate = from ? new Date(from) : null;
  const toDate = to ? new Date(to) : null;
  if (fromDate && !Number.isNaN(fromDate.getTime())) {
    query.createdAt = { ...query.createdAt, $gte: fromDate };
  }
  if (toDate && !Number.isNaN(toDate.getTime())) {
    // A bare date means the whole of that day.
    if (!String(to).includes("T")) toDate.setHours(23, 59, 59, 999);
    query.createdAt = { ...query.createdAt, $lte: toDate };
  }

  /*
   * Every image the filters match, not just the ones on this page — the
   * badge shows this. Only on page one: a cursor page would count a slice.
   */
  const totalPromise =
    before || after
      ? Promise.resolve(null)
      : Generation.aggregate([
          // Cast through a query first: `aggregate` skips Mongoose's casting,
          // so string ids and dates in the filter would otherwise match nothing.
          { $match: Generation.find(query).cast() },
          { $group: { _id: null, images: { $sum: { $size: { $ifNull: ["$response.outputAssets", []] } } } } },
        ]).then((rows) => rows[0]?.images ?? 0);

  const [generations, totalImages] = await Promise.all([
    Generation.find(query)
      .select(WITHOUT_PROMPT)
      .sort({ createdAt: -1 })
      .limit(limit + 1)
      .lean(),
    totalPromise,
  ]);

  const hasMore = generations.length > limit;
  const page = hasMore ? generations.slice(0, limit) : generations;

  res.json({
    status: "success",
    items: await attachDetails(page.map((generation) => toHistoryItem(generation, req.dbUser))),
    ...(totalImages === null ? {} : { totalImages }),
    nextCursor: hasMore ? page[page.length - 1].createdAt.toISOString() : null,
    canReadTeam: hasPermission(req.dbUser, "result.read.others"),
    // The search as it was actually run, where a misspelt word was corrected.
    correctedSearch: corrected,
  });
});

/**
 * One result by its generation id — how a Campaign Kit or Festive Poster tile
 * in the Kits tab opens the same viewer the results grid does. Those runs are
 * left out of the listing above (they belong to the Kits tab), so they are
 * fetched here instead, under the same reach: a kit a teammate can see in the
 * grid opens, anything else is a 404.
 */
router.get("/item/:id", async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
  const generation = await Generation.findOne({ ...buildScopeFilter(req.dbUser, true), _id: req.params.id })
    .select(WITHOUT_PROMPT)
    .lean();
  if (!generation) return notFound(res);
  const [item] = await attachDetails([toHistoryItem(generation, req.dbUser)]);
  res.json({ status: "success", item });
});

/**
 * What the filter dropdowns can offer.
 *
 * Needed once filtering moved to the server: the page used to build its
 * member list from whatever rows had been paged in, which was wrong in both
 * directions — someone who had not appeared in the first two pages could not
 * be filtered for at all, and the list shrank as soon as a filter narrowed
 * the grid. Distinct over the same scope the rows use, so it offers exactly
 * the people whose work this caller is allowed to see.
 */
router.get("/facets", async (req, res) => {
  const scopeFilter = buildScopeFilter(req.dbUser, req.query.scope === "team");
  const [members, tools, qualities] = await Promise.all([
    Generation.distinct("userName", scopeFilter),
    Generation.distinct("tool", scopeFilter),
    Generation.distinct("request.params.quality", scopeFilter),
  ]);

  res.json({
    status: "success",
    members: members.filter(Boolean).sort(),
    tools: tools.filter(Boolean).sort(),
    // Offered in resolution order rather than alphabetically, where "1K, 2K,
    // 4K" would sort as "1K, 2K, 4K" by luck and "512, 1K, 2K" would not.
    qualities: qualities.filter(Boolean).sort((a, b) => parseInt(a, 10) - parseInt(b, 10)),
  });
});

function toHistoryItem(generation, dbUser) {
  return {
    id: String(generation._id),
    conversationId: String(generation.conversationId),
    tool: generation.tool,
    model: generation.model?.modelLabel || generation.model?.modelId,
    quality: generation.request?.params?.quality || null,
    // Whether the current caller is the one who ran this — the id scheme
    // behind `userId` isn't the frontend's business, only the verdict is.
    isOwn: String(generation.userId) === String(dbUser._id),
    userName: generation.userName,
    createdAt: generation.createdAt,
    outputs: (generation.response?.outputAssets || []).map(toPublicAsset),
    // The image(s) the run was given, so a text-out tool's tile can show what
    // the answer is about instead of just the words.
    inputAssets: (generation.request?.inputAssets || []).map(toPublicAsset),
    // What a text-out tool produced. Null for every tool that makes pictures,
    // so a tile renders images when it has them and the answer when it
    // doesn't — one shape either way.
    text: generation.response?.text || null,
    /**
     * The document this run wrote, where it wrote one — a Marketing Kit.
     *
     * Exposed so History can open the deck rather than show the raw answer:
     * an Affinity run's stored text is the model's JSON, which is the right
     * thing to keep and the wrong thing to read.
     */
    kitId: generation.request?.params?.kitId || null,
    /** Which surface reopens it. Null on runs recorded before it was stored — those are Affinity decks. */
    kitKind: generation.request?.params?.kitKind || null,
    /**
     * A tool's sub-mode, where it has its own page — Image Cleaning's
     * "product_views", "replacement" and "shank". History names and filters
     * those runs by their card (CLEANING_SUBTOOLS), and reopens them on it.
     */
    mode: generation.request?.params?.mode || null,
  };
}

/** What a studio 360°'s reading saw in a photo (prompts/video.js PHOTO_SHOWS), named the way the page names angles. */
const SHOWN_AS = {
  front: "Front",
  "side-front-left": "Left side",
  "side-front-right": "Right side",
  back: "Back",
  "three-quarter": "Three-quarter",
  top: "Top",
  bottom: "Bottom",
  detail: "Detail",
  worn: "Worn",
};

/**
 * An Image to Video run's angle for each photo, in the photos' order: the slot it was put in (saved since
 * 2026-12-09). Older 360°s still tell: a studio one by what its reading saw in each photo, a photo turn by
 * its pinned angles (a studio run's `angles` are the turn's stops, not its photos). Null for an older Veo
 * clip, which kept neither.
 */
function videoViewLabels(params = {}) {
  if (Array.isArray(params.viewLabels)) return params.viewLabels;
  if (params.studio && Array.isArray(params.reading?.photos)) {
    return params.reading.photos.map((photo) => SHOWN_AS[photo?.shows] ?? null);
  }
  if (params.mode === "turntable" && !params.studio && Array.isArray(params.angles)) return params.angles;
  return null;
}

/**
 * The full thread behind one History tile, in turn order — what a tool page
 * needs to rebuild its chat and pick up where the conversation left off.
 *
 * Only the conversation's own owner may resume it. Anyone else gets it only
 * with `org.conversations.read`, only if the thread is within their data
 * scope — the same reach that put its tile in their History — and only
 * read-only: the response says `readOnly`, the tool page drops its composer,
 * and recordGeneration refuses a turn on someone else's conversation. Every
 * such view is audited, since it is one person reading another's work.
 */
router.get("/conversations/:id", async (req, res) => {
  const [generations, conversation] = await Promise.all([
    Generation.find({ conversationId: req.params.id, tenantId: req.dbUser.tenantId, deletedAt: null })
      .select(WITHOUT_PROMPT)
      .sort({ sequence: 1 })
      .lean(),
    Conversation.findById(req.params.id).select("details").lean(),
  ]);

  if (generations.length === 0) {
    return notFound(res);
  }
  const owner = generations[0];
  const isOwn = String(owner.userId) === String(req.dbUser._id);

  if (!isOwn) {
    const forbidden = () =>
      res.status(403).json({ status: "error", message: "you can only continue your own generations", code: "forbidden" });

    if (!req.isSuperAdmin && !hasPermission(req.dbUser, "org.conversations.read")) return forbidden();

    // Within reach = at least one of its turns would appear in their team
    // History. Checked against the same filter, so the two can never disagree.
    if (!req.isSuperAdmin) {
      const inScope = await Generation.exists({ ...buildScopeFilter(req.dbUser, true), conversationId: req.params.id });
      if (!inScope) return forbidden();
    }

    logRequestAudit(req, {
      tenantId: req.dbUser.tenantId,
      action: "conversation.viewed",
      status: "success",
      targetType: "conversation",
      targetId: String(req.params.id),
      message: `viewed ${owner.userName || "a colleague"}'s ${owner.tool} chat`,
      metadata: { ownerId: String(owner.userId), ownerName: owner.userName || null, tool: owner.tool },
    });
  }

  res.json({
    status: "success",
    tool: owner.tool,
    readOnly: !isOwn,
    ownerName: isOwn ? null : owner.userName || null,
    ...publicDetails(conversation?.details),
    generations: generations.map((g) => ({
      id: String(g._id),
      sequence: g.sequence,
      userPrompt: g.request?.userPrompt || null,
      model: g.model?.modelLabel || g.model?.modelId,
      quality: g.request?.params?.quality || null,
      // Chat to Edit: what the picture must stay in later turns — see prompts/chatToEdit.js lookAfter.
      // Runs of Product Background's old page, which reopen there too, only say which background they were given.
      look: g.request?.params?.look || (g.tool === "product_background" ? lookAfter(g.tool, g.request?.params?.background) : null),
      inputAssets: (g.request?.inputAssets || []).map(toPublicAsset),
      outputAssets: (g.response?.outputAssets || []).map(toPublicAsset),
      // What a text-out tool produced — absent from `outputAssets`, which is
      // only ever pictures.
      text: g.response?.text || null,
      // Product Views: the piece, and the angle of each input and output, so
      // the page can lay the run back out in its boxes.
      ...(g.request?.params?.mode === "product_views"
        ? {
            productViews: {
              category: g.request.params.category || "ring",
              photoViews: g.request.params.photoViews || [],
              outputViews: g.request.params.outputViews || null,
            },
          }
        : {}),
      // Replacement: what the new piece is, so a reopened chat can go on
      // changing it. The photo and the product shot are the first turn's
      // "uploaded" and "reference" inputs.
      ...(g.request?.params?.mode === "replacement"
        ? {
            replacement: {
              category: g.request.params.category || "ring",
              size: g.request.params.size || null,
              description: g.request.params.description || null,
            },
          }
        : {}),
      // Image to Video: which angle each photo is, and whether the clip is a 360° made to loop.
      ...(g.tool === "image_to_video"
        ? { video: { viewLabels: videoViewLabels(g.request?.params), turntable: g.request?.params?.mode === "turntable" } }
        : {}),
    })),
  });
});

/**
 * Sets or clears a thread's design number after the fact — for a run started
 * without one, or one typed wrong. The owner's own threads only: it is their
 * label on their work, and a colleague reading it has no business renaming it.
 * Anything else is a 404, as with deleting.
 *
 * An empty value clears it. Stored on the conversation, so every turn of the
 * thread shows the new number at once.
 */
router.patch("/conversations/:id/details", async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);

  const details = readDetails(req.body);
  const conversation = await Conversation.findOneAndUpdate(
    { _id: req.params.id, tenantId: req.dbUser.tenantId, userId: req.dbUser._id, deletedAt: null },
    {
      $set: {
        "details.designNo": details?.designNo ?? null,
        "details.designNoKey": details?.designNoKey ?? null,
      },
    },
    { new: true }
  )
    .select("details")
    .lean();
  if (!conversation) return notFound(res);

  res.json({ status: "success", ...publicDetails(conversation.details) });
});

/**
 * Removes one generation from history for good: its output images are
 * deleted from R2 first, then the generation and its assets are marked
 * deleted — never the other way round, so a row never points at bytes that
 * are already gone but claims otherwise.
 */
router.delete("/:id", async (req, res) => {
  try {
    return await deleteGeneration(req, res);
  } catch (err) {
    /*
     * Express 4 does not catch a rejection from an async handler: it never
     * reaches the error middleware, so nothing answers the request and the
     * client waits forever. On the Delete button that reads as a spinner
     * that never stops and a tile that never goes away — a hang, not an
     * error. A failure has to come back as a reply.
     *
     * A malformed id is the ordinary case (Mongoose throws CastError rather
     * than returning null), and it means the same thing as no match.
     */
    if (err.name === "CastError") {
      return notFound(res);
    }
    console.error(`history delete: ${req.params.id} failed:`, err);
    return res.status(500).json({ status: "error", message: "Could not delete that result", code: "delete_failed" });
  }
});

/**
 * Your own result, always. A colleague's only with `org.results.delete`, and
 * only one within your data scope — the same filter that put its tile in
 * your team History, so you can delete exactly what you can see and nothing
 * further. Anything else is a 404, not a 403: whether someone else's result
 * exists is not something to confirm to a caller who may not touch it.
 */
async function deleteGeneration(req, res) {
  const own = await Generation.findOne({
    _id: req.params.id,
    tenantId: req.dbUser.tenantId,
    userId: req.dbUser._id,
    deletedAt: null,
  });

  let generation = own;
  if (!generation) {
    if (!req.isSuperAdmin && !hasPermission(req.dbUser, "org.results.delete")) return notFound(res);
    generation = await Generation.findOne(
      req.isSuperAdmin
        ? { _id: req.params.id, tenantId: req.dbUser.tenantId, deletedAt: null }
        : { ...buildScopeFilter(req.dbUser, true), _id: req.params.id }
    );
  }
  if (!generation) return notFound(res);

  // Optional all the way down: a row that never got as far as recording its
  // assets is exactly the kind of row a user wants to clear out, so it must
  // not be the one that can't be deleted.
  const assetIds = [...(generation.request?.inputAssetIds || []), ...(generation.response?.outputAssetIds || [])];
  const assets = await Asset.find({ _id: { $in: assetIds }, deletedAt: null });

  await Promise.all(
    assets.flatMap((asset) => {
      // The thumbnail and its small copy are separate objects under the same
      // prefix — skipping them here would leave them orphaned in the bucket
      // with nothing left pointing at them.
      const thumbKey = asset.thumbnail?.s3Key;
      // A photo used in a Live Lookbook also has its page copy; deleting one that isn't there is harmless.
      const keys = [asset.s3Key, thumbKey, thumbKey && smallKeyFor(thumbKey), asset.lite?.s3Key, asset.s3Key && webKeyFor(asset.s3Key)].filter(Boolean);
      return keys.map(async (key) => {
        try {
          await deleteObject(key);
        } catch (err) {
          console.error(`history delete: could not remove R2 object ${key} for asset ${asset._id}:`, err.message);
        }
      });
    })
  );

  const now = new Date();
  await Asset.updateMany({ _id: { $in: assetIds } }, { deletedAt: now });
  generation.deletedAt = now;
  await generation.save();

  // Other open History pages drop the tile if they have it. The id alone,
  // which says nothing to a page that never had the tile.
  emitToTenant(req.dbUser.tenantId, "history:changed", { kind: "removed", id: String(generation._id) });

  // Removing a colleague's work is the kind of thing someone later asks
  // "who did this" about. Clearing out your own is just housekeeping.
  if (!own) {
    logRequestAudit(req, {
      tenantId: req.dbUser.tenantId,
      action: "generation.deleted",
      status: "success",
      targetType: "generation",
      targetId: String(generation._id),
      message: `deleted ${generation.userName || "a colleague"}'s ${generation.tool} result`,
      metadata: {
        ownerId: String(generation.userId),
        ownerName: generation.userName || null,
        tool: generation.tool,
        conversationId: generation.conversationId ? String(generation.conversationId) : null,
      },
    });
  }

  return res.json({ status: "success" });
}

module.exports = router;
