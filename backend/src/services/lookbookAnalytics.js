const mongoose = require("mongoose");
const Lookbook = require("../models/lookbook");
const LookbookSlug = require("../models/lookbookSlug");
const LookbookEvent = require("../models/lookbookEvent");
const { EVENT_TYPES } = require("../models/lookbookEvent");

/**
 * Who opened a published Live Lookbook and what they did on it.
 *
 * Recording is open to anyone with the link (the page's own script calls it), so it trusts
 * nothing: the page is found by its link name, every field is cut to length, and the visitor's
 * address and device come from the request, never from the body.
 *
 * What a visitor can be known by is what their browser sends: address, rough place (only where a
 * proxy in front adds it), device, browser, language, where they came from. A name, email or phone
 * number is never sent by a browser, so none is stored; a lookbook would have to ask for it.
 */

const MAX_EVENTS_PER_CALL = 10;
const DAY = 24 * 3600 * 1000;

/** link name → { lookbookId, tenantId, until }, so a busy page's events don't each cost a lookup. */
const known = new Map();
const KNOWN_FOR = 60_000;

async function pageFor(rawSlug) {
  const slug = String(rawSlug || "").toLowerCase().slice(0, 100);
  const hit = known.get(slug);
  if (hit && hit.until > Date.now()) return hit.page;
  const claim = await LookbookSlug.findOne({ slug }).select("lookbookId").lean();
  const doc = claim ? await Lookbook.findOne({ _id: claim.lookbookId, deletedAt: null, status: "published" }).select("tenantId").lean() : null;
  const page = doc ? { lookbookId: doc._id, tenantId: doc.tenantId } : null;
  if (known.size > 5000) known.clear();
  known.set(slug, { page, until: Date.now() + KNOWN_FOR });
  return page;
}

const text = (value, max) => (typeof value === "string" ? value.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, max) : "");

/** Device, browser and system from the User-Agent, in plain words. Enough to tell phones from computers; not a full parser. */
function describeAgent(agent = "") {
  const ua = String(agent);
  const device = /iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ? "Tablet" : /Mobi|iPhone|iPod|Android/i.test(ua) ? "Mobile" : "Computer";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Firefox|FxiOS/.test(ua)
          ? "Firefox"
          : /Chrome|CriOS/.test(ua)
            ? "Chrome"
            : /Safari/.test(ua)
              ? "Safari"
              : /Instagram|FBAN|FBAV/.test(ua)
                ? "In-app browser"
                : "Other";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : "Other";
  return { device, browser, os };
}

/** The visitor's own address: Express has already looked through the one proxy it trusts. */
const cleanIp = (ip) => text(String(ip || "").replace(/^::ffff:/, ""), 64);

/** Where in the world, only when something in front of the API adds it (Cloudflare, Vercel). Never guessed. */
function placeFrom(headers) {
  const pick = (...names) => {
    for (const name of names) {
      const value = headers[name];
      if (typeof value === "string" && value) return value;
    }
    return "";
  };
  const decode = (value) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  const country = pick("cf-ipcountry", "x-vercel-ip-country", "x-country-code").toUpperCase();
  return {
    country: country === "XX" || country === "T1" ? "" : text(country, 8),
    region: text(decode(pick("cf-region", "x-vercel-ip-country-region")), 80),
    city: text(decode(pick("cf-ipcity", "x-vercel-ip-city")), 80),
  };
}

/** A page's own address only: a referrer's path and query can carry anything, so only its host is kept. */
function referrerHost(value) {
  try {
    return text(new URL(value).hostname, 200);
  } catch {
    return "";
  }
}

/**
 * Stores what the page reported. Returns how many were kept (0 for an unknown page or empty list).
 * `request` is { ip, headers }, from the HTTP request.
 */
async function recordEvents({ slug, body, request }) {
  const page = await pageFor(slug);
  if (!page) return 0;
  const visitorId = text(body?.visitorId, 64);
  if (!visitorId) return 0;
  const list = (Array.isArray(body?.events) ? body.events : []).slice(0, MAX_EVENTS_PER_CALL);

  const agent = describeAgent(request.headers["user-agent"]);
  const shared = {
    lookbookId: page.lookbookId,
    tenantId: page.tenantId,
    visitorId,
    ip: cleanIp(request.ip),
    ...placeFrom(request.headers),
    ...agent,
    language: text(String(request.headers["accept-language"] || "").split(",")[0], 16),
    screen: text(body?.screen, 16),
    referrer: referrerHost(body?.referrer),
  };
  const rows = list
    .filter((event) => EVENT_TYPES.includes(event?.type))
    .map((event) => ({
      ...shared,
      type: event.type,
      cardId: text(event.cardId, 40),
      cardType: text(event.cardType, 24),
      label: text(event.label, 120),
    }));
  if (rows.length) await LookbookEvent.insertMany(rows, { ordered: false });
  return rows.length;
}

const validZone = (zone) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/** One entry for each of the last `count` days in the owner's time zone, quiet days as 0, so the bars have no gaps. */
function dayBars(rows, count, zone) {
  const visits = new Map(rows.map((row) => [row._id, row.visits]));
  // "en-CA" writes a date as YYYY-MM-DD, the same shape the query groups by.
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
  const out = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const day = format.format(new Date(Date.now() - back * DAY));
    out.push({ day, visits: visits.get(day) || 0 });
  }
  return out;
}

/** The owner's figures for one page over the last `days` days. */
async function summarize({ dbUser, id, days, timeZone }) {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  const owned = await Lookbook.findOne({ _id: id, tenantId: dbUser.tenantId, userId: dbUser._id, deletedAt: null }).select("_id").lean();
  if (!owned) return null;

  const span = [7, 30, 90, 365].includes(days) ? days : 30;
  const zone = typeof timeZone === "string" && validZone(timeZone) ? timeZone : "UTC";
  const match = { lookbookId: owned._id, createdAt: { $gte: new Date(Date.now() - span * DAY) } };
  const top = (field, limit = 6) => [
    { $match: { ...match, type: "view" } },
    { $group: { _id: `$${field}`, visits: { $sum: 1 } } },
    { $match: { _id: { $ne: "" } } },
    { $sort: { visits: -1 } },
    { $limit: limit },
  ];

  const [types, people, perDay, clicked, devices, browsers, countries, referrers, visitors] = await Promise.all([
    LookbookEvent.aggregate([{ $match: match }, { $group: { _id: "$type", n: { $sum: 1 } } }]),
    LookbookEvent.aggregate([{ $match: match }, { $group: { _id: "$visitorId" } }, { $count: "n" }]),
    LookbookEvent.aggregate([
      { $match: { ...match, type: "view" } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: zone } }, visits: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    LookbookEvent.aggregate([
      { $match: { ...match, type: { $ne: "view" } } },
      { $group: { _id: { type: "$type", cardType: "$cardType", label: "$label" }, n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 10 },
    ]),
    LookbookEvent.aggregate(top("device")),
    LookbookEvent.aggregate(top("browser")),
    LookbookEvent.aggregate(top("country")),
    LookbookEvent.aggregate(top("referrer")),
    LookbookEvent.aggregate([
      { $match: match },
      { $sort: { createdAt: 1 } },
      {
        $group: {
          _id: "$visitorId",
          firstSeen: { $first: "$createdAt" },
          lastSeen: { $last: "$createdAt" },
          visits: { $sum: { $cond: [{ $eq: ["$type", "view"] }, 1, 0] } },
          clicks: { $sum: { $cond: [{ $eq: ["$type", "view"] }, 0, 1] } },
          contacts: { $sum: { $cond: [{ $eq: ["$type", "contact"] }, 1, 0] } },
          ip: { $last: "$ip" },
          country: { $last: "$country" },
          city: { $last: "$city" },
          device: { $last: "$device" },
          browser: { $last: "$browser" },
          os: { $last: "$os" },
          referrer: { $first: "$referrer" },
          language: { $last: "$language" },
        },
      },
      { $sort: { lastSeen: -1 } },
      { $limit: 300 },
    ]),
  ]);

  // The period before this one, for "up or down from last time"; who was here before (returning);
  // and the shapes of the visits over the day and the week, in the owner's time zone.
  const since = match.createdAt.$gte;
  const before = { lookbookId: owned._id, createdAt: { $gte: new Date(since.getTime() - span * DAY), $lt: since } };
  const ids = await LookbookEvent.distinct("visitorId", match);
  const [prevTypes, prevPeople, earlier, byHour, byWeekday, systems, languages, cities, byCard, contactKinds] = await Promise.all([
    LookbookEvent.aggregate([{ $match: before }, { $group: { _id: "$type", n: { $sum: 1 } } }]),
    LookbookEvent.aggregate([{ $match: before }, { $group: { _id: "$visitorId" } }, { $count: "n" }]),
    // Beyond a few thousand people the exact split isn't worth the query.
    ids.length && ids.length <= 20000
      ? LookbookEvent.distinct("visitorId", { lookbookId: owned._id, createdAt: { $lt: since }, visitorId: { $in: ids } })
      : Promise.resolve(null),
    LookbookEvent.aggregate([{ $match: { ...match, type: "view" } }, { $group: { _id: { $hour: { date: "$createdAt", timezone: zone } }, visits: { $sum: 1 } } }]),
    LookbookEvent.aggregate([{ $match: { ...match, type: "view" } }, { $group: { _id: { $isoDayOfWeek: { date: "$createdAt", timezone: zone } }, visits: { $sum: 1 } } }]),
    LookbookEvent.aggregate(top("os")),
    LookbookEvent.aggregate(top("language")),
    LookbookEvent.aggregate(top("city")),
    LookbookEvent.aggregate([{ $match: { ...match, type: { $ne: "view" } } }, { $group: { _id: "$cardType", n: { $sum: 1 } } }, { $match: { _id: { $ne: "" } } }, { $sort: { n: -1 } }, { $limit: 12 }]),
    LookbookEvent.aggregate([{ $match: { ...match, type: "contact" } }, { $group: { _id: "$label", n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 8 }]),
  ]);
  const countOf = (rows, type) => rows.find((row) => row._id === type)?.n || 0;
  const filled = (rows, size, from) => Array.from({ length: size }, (_, index) => ({ at: index + from, visits: rows.find((row) => row._id === index + from)?.visits || 0 }));

  const count = (type) => types.find((row) => row._id === type)?.n || 0;
  const named = (rows) => rows.map((row) => ({ name: row._id, visits: row.visits }));
  return {
    days: span,
    totals: { visits: count("view"), visitors: people[0]?.n || 0, clicks: count("click"), zooms: count("zoom"), contacts: count("contact") },
    previous: { visits: countOf(prevTypes, "view"), visitors: prevPeople[0]?.n || 0, clicks: countOf(prevTypes, "click"), zooms: countOf(prevTypes, "zoom"), contacts: countOf(prevTypes, "contact") },
    returning: earlier ? earlier.length : null,
    byHour: filled(byHour, 24, 0),
    // ISO weekdays: 1 is Monday, 7 is Sunday.
    byWeekday: filled(byWeekday, 7, 1),
    systems: named(systems),
    languages: named(languages),
    cities: named(cities),
    byCard: byCard.map((row) => ({ card: row._id, count: row.n })),
    contactKinds: contactKinds.map((row) => ({ label: row._id || "Contact", count: row.n })),
    perDay: dayBars(perDay, Math.min(span, 90), zone),
    topClicks: clicked.map((row) => ({ type: row._id.type, card: row._id.cardType, label: row._id.label, count: row.n })),
    devices: named(devices),
    browsers: named(browsers),
    countries: named(countries),
    referrers: named(referrers),
    visitors: visitors.map(({ _id, ...rest }) => ({ id: String(_id), ...rest })),
  };
}

/** What one visitor did, newest first: the owner's view of a row in the visitors table. */
async function visitorTimeline({ dbUser, id, visitorId }) {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  const owned = await Lookbook.findOne({ _id: id, tenantId: dbUser.tenantId, userId: dbUser._id, deletedAt: null }).select("_id").lean();
  if (!owned) return null;
  const rows = await LookbookEvent.find({ lookbookId: owned._id, visitorId: text(visitorId, 64) })
    .sort({ createdAt: -1 })
    .limit(200)
    .select("type cardType label createdAt -_id")
    .lean();
  return rows;
}

module.exports = { recordEvents, summarize, visitorTimeline, describeAgent };
