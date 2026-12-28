const sharp = require("sharp");
const r2 = require("./r2");

/** Long edge, in pixels: a grid tile is about 200px wide, so this stays sharp there at under a third of the thumbnail's bytes. */
const SMALL_MAX_SIDE = 320;

/**
 * The smallest copy of a picture, `<id>_small.webp` beside its
 * `<id>_thumb.webp` — for grids and the little tiles, where most pictures are
 * seen. Recorded nowhere: its address follows from the thumbnail's, and the
 * site falls back to the thumbnail wherever it is missing.
 */
const smallKeyFor = (thumbKey) => thumbKey.replace(/_thumb\.webp$/, "_small.webp");

/** Made from the thumbnail rather than the original, which can be a 4K file. */
const createSmallCopy = (thumbnail) =>
  sharp(thumbnail)
    .resize({ width: SMALL_MAX_SIDE, height: SMALL_MAX_SIDE, fit: "inside", withoutEnlargement: true, kernel: "lanczos3" })
    .webp({ quality: 82, smartSubsample: true })
    .toBuffer();

/** Best-effort: a failure costs a few kilobytes on a page, never the run or the thumbnail. */
async function saveSmallCopy(thumbKey, thumbnail) {
  try {
    await r2.uploadObject(smallKeyFor(thumbKey), await createSmallCopy(thumbnail), "image/webp");
  } catch (err) {
    console.error(`could not build the small copy for ${thumbKey}:`, err.message);
  }
}

module.exports = { smallKeyFor, createSmallCopy, saveSmallCopy };
