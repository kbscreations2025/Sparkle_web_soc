/**
 * Corel / CAD to Render — the jeweller's CAD sheet in, finished product photos
 * out, one image per view they picked.
 *
 * The sheet shows one piece from several sides, with its measurements and
 * notes. All of it goes with every image, so each view is drawn from the whole
 * design rather than from the one drawing that looks most like it. Unlike
 * Sketch to Image's CAD sheet, which comes back as the same sheet made real,
 * nothing of the sheet's layout survives here.
 *
 * The pieces and views are the user's own table (Dec 2026). Where the Views
 * Generator shoots the same angle, its wording is used as it is.
 */
const { PURE_WHITE_NOTE, buildReferenceNote } = require("./shared");
const { VIEW_BY_ID, CATEGORIES: SHOWN_AS } = require("./productViews");

const camera = (id) => VIEW_BY_ID.get(id).camera;

const RING = {
  front:
    "FRONT VIEW — the ring laid back with its top facing the camera: the centre stone face-on in the middle, or the middle of the row of stones on a band, the shoulders sweeping out evenly to the left and right, and the rest of the band foreshortened into a low, shallow curve below, the polished inside of it just visible.",
  tilted:
    "TILTED THREE-QUARTER VIEW — the ring leaning diagonally across the frame, its band running from the lower left up to the upper right, seen from about 45° and slightly above: the top of the ring turned towards the camera at the upper part of the frame, and the open circle of the band visible as a narrow oval.",
};
const SET = "This is a bridal SET of two rings, the engagement ring and its matching wedding band, worn together: ";

/** Per kind of piece: what the prompt calls it, how it is framed, and its views in the order the page shows them. */
const CAD_CATEGORIES = {
  ring: {
    piece: "ring",
    framing: "The whole ring in frame, centred, nothing cropped.",
    views: [
      { id: "ring-front", label: "Front", camera: RING.front },
      { id: "ring-upright", label: "Upright", camera: camera("upright") },
      { id: "ring-side", label: "Side", camera: camera("side") },
      { id: "ring-tilted", label: "Tilted 3/4", camera: RING.tilted },
    ],
  },
  bridal: {
    piece: "bridal ring set",
    framing: "Everything the view asks for in frame, centred, nothing cropped.",
    views: [
      { id: "bridal-front", label: "Front", camera: `${SET}show both, nested against each other. ${RING.front}` },
      {
        id: "bridal-upright",
        label: "Upright",
        camera: `${SET}show ONLY the engagement ring here, without the wedding band. ${camera("upright")}`,
      },
      { id: "bridal-side", label: "Side", camera: `${SET}show both, nested side by side. ${camera("side")}` },
      { id: "bridal-tilted", label: "Tilted 3/4", camera: `${SET}show both, nested against each other. ${RING.tilted}` },
    ],
  },
  bangle: shared("bangle", ["bangle-front", "bangle-upright", "bangle-side", "bangle-angle"]),
  bracelet: shared("bracelet", ["bracelet-loop", "bracelet-straight", "bracelet-clasp"]),
  necklace: shared("necklace", ["necklace-full", "necklace-close"]),
  earrings: shared("earrings", ["earring-front-side", "earring-pair", "earring-front-angle"]),
  pendant: {
    ...shared("pendant", ["pendant-front", "pendant-side"]),
    views: [
      ...shared("pendant", ["pendant-front", "pendant-side"]).views,
      {
        id: "pendant-angle",
        label: "3/4 angle",
        camera:
          "THREE-QUARTER VIEW — the pendant hanging straight but turned about 35° to one side, so its face is still clearly seen while the depth of the setting and the metal side wall show along one edge, its chain rising out of the top of the frame.",
      },
    ],
  },
};

/** A kind of piece the Views Generator shoots from the same angles. */
function shared(category, ids) {
  const { piece, framing } = SHOWN_AS[category];
  return { piece, framing, views: ids.map((id) => ({ id, label: VIEW_BY_ID.get(id).label, camera: camera(id) })) };
}

/**
 * What gives a render away as computer-made. Asked for "sparkle", image models
 * paint star-shaped glints on the stones, so the sparkle is described as what
 * a camera sees instead: contrast between facets.
 */
const REAL_PHOTO_NOTE =
  "REAL PHOTOGRAPH, NOT A RENDER: it must pass for a photo of the finished piece taken in a studio. No star-shaped sparkles, starbursts, glints with rays, lens flares, glow, bloom or floating light specks anywhere, on the stones, the metal or the background. No plastic, waxy or airbrushed surfaces.";

/** Over the list read from the drawing (services/cadDetails.js) and corrected by the jeweller. */
const EXACT_NOTE =
  "EXACT DETAILS, checked by the jeweller. These numbers and places are right, even where the drawing is hard to read. Set out the stones by them first, evenly spaced, then draw. A stone partly under a prong still counts, and what this camera angle hides, or this view leaves out, stays out. For a pair, the counts are for each of the two:";

/** One photograph: the whole sheet as the truth about the piece, this one camera position. */
function buildCadViewPrompt({ category, viewId, sheetCount = 1, notes, details }) {
  const kind = CAD_CATEGORIES[category] ?? CAD_CATEGORIES.ring;
  const view = kind.views.find((entry) => entry.id === viewId) ?? kind.views[0];
  const words = notes?.trim();

  return [
    `The attached ${sheetCount > 1 ? "images are CAD drawings" : "image is a CAD drawing"} of ONE ${kind.piece}, shown from several sides. Study every drawing first and work out the single piece they all agree on. Then produce ONE studio product photograph of that finished piece, made in real metal and gemstones.`,
    `${view.camera}\nOnly this one view: never the sheet's layout, several views side by side, or a collage.`,
    [
      "THE PIECE — copy the design exactly:",
      "- The same outline, band width and taper, head height, gallery, openings, prongs (number, shape and position) and stones (number, cut, size and position). Do not add, remove, simplify or redesign anything.",
      // On its first real run a halo of 16 came back with 13 stones, and prongs drawn top, bottom, left and right moved to the corners.
      "- Count before you draw: in the view that faces the stones, count the small stones all the way round or along each row, including any partly hidden under a prong. The photograph has exactly that many, at the drawn size and spacing: never fewer, larger ones.",
      "- Prongs stay at the clock positions where they are drawn. Prongs at 12, 3, 6 and 9 o'clock stay there and never move to the corners, and corner prongs stay at the corners.",
      "- Where the requested view shows the piece from a side that is drawn, follow that drawing. Where it falls between drawings, combine them. Where no drawing shows a part, keep it plain.",
      "- Measurements give the true proportions: where both are written, FINAL is the finished size. Notes that point at a part (such as \"Milligrain\") name a real detail: make it exactly where they point, and nowhere else.",
      "- Lines, arrows, brackets, numbers, titles and writing are not part of the piece. None of them appears in the photograph.",
    ].join("\n"),
    [
      "MATERIALS:",
      `- Metal: ${words ? "what the notes below say; else " : ""}the metal the drawing is coloured in. CAD yellow, mustard or orange is 18K yellow gold; grey or silver is white gold; pink is rose gold. Turn the flat CAD colour into real, solid, high-polished metal of a natural colour, with crisp studio reflections and soft edges where it has been polished by hand.`,
      `- Stones: ${words ? "what the notes below say; else " : ""}white, grey or clear stones are natural white diamonds, and coloured ones are gemstones of that colour. The flat grey stones of a CAD are only placeholders: give each its real facet pattern for its cut, clear and bright, lively through strong contrast between white and dark facets and only a hint of spectral colour. Small stones are each separate, sharp and individually set.`,
    ].join("\n"),
    details ? `${EXACT_NOTE}\n${details}` : "",
    REAL_PHOTO_NOTE,
    `Pure white #FFFFFF background, soft even studio light, sharp focus on the whole piece. Directly under the piece, only a small, faint, soft natural contact shadow: no hard or long shadow, no mirror reflection. ${kind.framing} Square 1:1 image.`,
    PURE_WHITE_NOTE,
    words ? `JEWELLER'S NOTES (these win where they say something): ${words}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** A follow-up on one of the photographs. */
function buildCadRefinePrompt({ instruction, referenceCount = 0, data }) {
  return (
    `Apply this modification to this jewellery photograph (the first image): ${instruction}.` +
    buildReferenceNote(referenceCount) +
    ` Keep the same piece, camera angle, studio lighting and every detail the request leaves alone.${data?.details ? ` Unless the request changes them, the piece keeps these exactly:\n${data.details}\n` : ""} ${REAL_PHOTO_NOTE} ${PURE_WHITE_NOTE}`
  );
}

/** Added when a photo is made again because the check found it wrong. */
const correctionNote = (wrong) =>
  `\n\nThe last attempt was refused for these mistakes. Get them right this time: ${wrong.join("; ")}.`;

module.exports = { CAD_CATEGORIES, buildCadViewPrompt, buildCadRefinePrompt, correctionNote };
