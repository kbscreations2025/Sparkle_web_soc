const fs = require("fs");
const path = require("path");

/**
 * The studio finish's gold swatch: one fixed picture of the target yellow-gold
 * tones, sent beside a photo being retouched. With the tones only written
 * into the prompt the gold still drifted from photo to photo; with the swatch
 * beside them it held noticeably closer across a set. Used by Image
 * Cleaning's studio retouch (jobs/cleaning.js) and by Chat to Edit's studio
 * finish (jobs/chatToEdit.js). Read once, on first use.
 */
const GOLD_SWATCH_PATH = path.join(__dirname, "..", "..", "assets", "cleaning", "gold-swatch.png");

let goldSwatch;

function loadGoldSwatch() {
  goldSwatch ??= { mimeType: "image/png", base64: fs.readFileSync(GOLD_SWATCH_PATH).toString("base64") };
  return goldSwatch;
}

module.exports = { loadGoldSwatch };
