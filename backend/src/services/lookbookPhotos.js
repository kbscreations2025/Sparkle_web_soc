const sharp = require("sharp");
const Lookbook = require("../models/lookbook");
const r2 = require("../storage/r2");
const { isOwnPublicUrl } = require("../storage/ownUrl");

/**
 * What the public page shows in place of a photo's original, which can be 9 MB:
 * a copy that is sharp on any screen, and a few hundred bytes of blur that
 * travel inside the page and fill the frame until the copy arrives. Zoom still
 * opens the original.
 *
 * Kept beside the published design (`published.photos`), never in it.
 */
const WEB_MAX_SIDE = 2048;
const BLUR_SIDE = 24;

/** Beside the original, as its thumbnail is: `<id>_web.webp`. */
const webKeyFor = (key) => r2.variantKeyFor(key, "web", "webp");

const isPhoto = (value) => value.kind === "image" && typeof value.url === "string";

/** Every photo on the page's cards, once each, in page order: the first screen's is made first. */
function photoUrls(cards, found = new Set()) {
  for (const value of Object.values(cards || {})) {
    if (!value || typeof value !== "object") continue;
    if (isPhoto(value)) found.add(value.url);
    else photoUrls(value, found);
  }
  return [...found];
}

/** The design as the public page gets it: each photo carrying its copy and blur, where they have been made. */
function withPhotos(design, photos) {
  const made = new Map((photos || []).map((photo) => [photo.url, photo]));
  const walk = (value) => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== "object") return value;
    if (isPhoto(value)) return { ...value, ...made.get(value.url) };
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, walk(child)]));
  };
  return made.size ? { ...design, cards: walk(design.cards) } : design;
}

async function makePhoto(url) {
  if (!isOwnPublicUrl(url)) return { url };
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`could not fetch the photo (${response.status})`);
  const image = sharp(Buffer.from(await response.arrayBuffer()), { failOn: "none", limitInputPixels: 100_000_000 });
  // A moving GIF would come out as its first frame.
  if ((await image.metadata()).format === "gif") return { url };

  const { data, info } = await image
    .rotate()
    .resize({ width: WEB_MAX_SIDE, height: WEB_MAX_SIDE, fit: "inside", withoutEnlargement: true, kernel: "lanczos3" })
    .webp({ quality: 86, smartSubsample: true })
    .toBuffer({ resolveWithObject: true });
  const key = webKeyFor(url.slice(r2.publicUrlFor("").length));
  await r2.uploadObject(key, data, "image/webp");

  // Behind a cutout the blur would show through as a ghost. Lossless: at this size WebP otherwise turns gold green.
  const { isOpaque } = await sharp(data).stats();
  const blur = isOpaque ? await sharp(data).resize(BLUR_SIDE, BLUR_SIDE, { fit: "inside" }).webp({ lossless: true }).toBuffer() : null;
  return { url, webUrl: r2.publicUrlFor(key), webWidth: info.width, blur: blur && `data:image/webp;base64,${blur.toString("base64")}` };
}

/** Publishes already seen to by this process, so visitors arriving together start it once. A failed photo waits for the next publish or restart. */
const started = new Set();
/** One photo at a time for the whole process: decoding a 4K original takes real memory. */
let queue = Promise.resolve();

/** Makes whatever the published page's photos still lack. The page works without them, so nothing waits for this. */
function preparePhotos(doc) {
  const { design, photos, publishedAt } = doc.published;
  const run = `${doc._id}:${+new Date(publishedAt)}`;
  const made = new Set((photos || []).map((photo) => photo.url));
  const missing = photoUrls(design?.cards).filter((url) => !made.has(url));
  if (!missing.length || started.has(run)) return queue;
  started.add(run);
  for (const url of missing) {
    queue = queue.then(async () => {
      try {
        const photo = await makePhoto(url);
        // Only onto the publish it was made for: a newer one looks after its own.
        await Lookbook.updateOne({ _id: doc._id, "published.publishedAt": publishedAt }, { $push: { "published.photos": photo } });
      } catch (err) {
        console.error(`[lookbook] page copy of ${url} failed:`, err.message);
      }
    });
  }
  return queue;
}

module.exports = { webKeyFor, photoUrls, withPhotos, preparePhotos };
