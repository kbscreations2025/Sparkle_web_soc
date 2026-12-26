/**
 * Product Views — the standard catalogue angles of one piece, from the photos
 * the person already has.
 *
 * The person picks what kind of piece it is, then places each photo they have
 * into the box for its angle; every box left empty is generated, one image
 * each. Each generated view is given all the photos, labelled with the angle
 * they show, so it draws the same piece from the new angle.
 *
 * Each kind of piece is showcased differently, so each category has its own set.
 * View ids are unique across categories.
 */

const VIEWS = [
  // ── Rings ──
  {
    id: "three-quarter",
    category: "ring",
    label: "3/4 angle",
    camera:
      "THREE-QUARTER VIEW — the classic e-commerce hero angle, about 45° from the front and slightly above, showing the top of the stone and the side of the setting and band together.",
  },
  {
    id: "front",
    category: "ring",
    label: "Front",
    camera:
      "FRONT VIEW — camera looking straight down at the top of the piece, the main stone facing the camera head-on and centred, the band or body spreading symmetrically to both sides.",
  },
  {
    id: "side",
    category: "ring",
    label: "Side",
    camera:
      "SIDE VIEW — a true side profile at the height of the piece: the setting, basket or gallery under the stone seen from the side, and the shank or body running away from the camera with any side stones visible along it.",
  },
  {
    id: "upright",
    category: "ring",
    label: "Upright",
    camera:
      "UPRIGHT VIEW — the piece standing upright facing the camera so you look through it: for a ring, the full circle of the band with the stone on top, the shoulders and any shank stones visible on both sides.",
  },

  // ── Bangles ──
  {
    id: "bangle-front",
    category: "bangle",
    label: "Front",
    camera:
      "FRONT VIEW — the bangle lying flat and closed, the camera in front of it and only slightly above, so it reads as a wide, shallow oval: the decorated front half running across the foreground facing the camera, the plain inside of the back half visible behind it.",
  },
  {
    id: "bangle-upright",
    category: "bangle",
    label: "Upright",
    camera:
      "UPRIGHT VIEW — the closed bangle standing on its edge and facing the camera, so you look straight through it: its full rounded outline, the decorated half across the top seen edge-on, the plain half with its hinge and clasp joints below.",
  },
  {
    id: "bangle-side",
    category: "bangle",
    label: "Side",
    camera:
      "SIDE VIEW — the bangle standing upright and turned 90° from the camera, so it is one narrow vertical strip: the full width of the band facing the camera, the decorated part running down from the top and the plain part below it. The opening of the bangle is not visible.",
  },
  {
    id: "bangle-angle",
    category: "bangle",
    label: "Tilted 3/4",
    camera:
      "TILTED THREE-QUARTER VIEW — the closed bangle set diagonally across the frame, from the lower left up to the upper right, seen from about 45°: the decorated face along the upper outer edge, the smooth inside of the other half visible through the narrow oval opening.",
  },

  // ── Bracelets ──
  {
    id: "bracelet-loop",
    category: "bracelet",
    label: "Clasp back",
    camera:
      "CLOSED FRONT VIEW — the bracelet fastened and lying in a wide, shallow oval, the camera in front of it and only slightly above: the stones of the front run across the foreground facing the camera, the fastened clasp in the middle of the far side at the back.",
  },
  {
    id: "bracelet-straight",
    category: "bracelet",
    label: "Laid straight",
    camera:
      "LAID STRAIGHT VIEW — the bracelet unfastened and laid out flat in one perfectly straight diagonal line from the upper left corner to the lower right, seen from directly above: every link and stone face up and evenly spaced, one half of the clasp at each end, both ends inside the frame.",
  },
  {
    id: "bracelet-clasp",
    category: "bracelet",
    label: "Clasp front",
    camera:
      "CLOSED CLASP VIEW — the bracelet fastened and lying in a wide, shallow oval, the camera in front of it and only slightly above, turned so the fastened clasp is in the middle of the foreground, facing the camera and in sharp focus, the rest of the bracelet curving away behind it.",
  },

  // ── Necklaces ──
  {
    id: "necklace-full",
    category: "necklace",
    label: "Full",
    camera:
      "FULL VIEW — the whole necklace laid out flat and symmetrical, seen from directly above: the fastened clasp at the top centre with any extender chain hanging straight down inside the loop, both sides of the chain running down evenly to the centre of the design at the bottom. All of it inside the frame, nothing cropped.",
  },
  {
    id: "necklace-close",
    category: "necklace",
    label: "Close-up",
    camera:
      "CLOSE-UP VIEW — the same necklace seen from directly above but much closer, only its lower front part filling the frame: the centre of the design at the bottom middle, the stations or stones on either side rising symmetrically, the chain running out of the top of the frame. The clasp is not visible.",
  },

  // ── Earrings ──
  {
    id: "earring-pair",
    category: "earrings",
    label: "Pair front",
    camera:
      "PAIR FRONT VIEW — both earrings of the pair side by side, each facing the camera head-on, the same size and level with each other, a small even gap between them, the posts hidden behind.",
  },
  {
    id: "earring-front-side",
    category: "earrings",
    label: "Front + side",
    camera:
      "FRONT AND PROFILE VIEW — the pair shown two ways in one image: on the left one earring facing the camera head-on; on the right the other earring turned 90° into a true side profile, showing the depth of the setting, the post running horizontally away from it and the butterfly back on the post.",
  },
  {
    id: "earring-front-angle",
    category: "earrings",
    label: "Front + 3/4",
    camera:
      "FRONT AND THREE-QUARTER VIEW — the pair shown two ways in one image, level with each other and at the same scale: on the left one earring facing the camera head-on, its post hidden behind; on the right the other earring turned only about 40°, NOT a full side profile, so its stones are still seen from the front while the metal side walls, the depth of the settings and the gallery behind them show along its right edge, with the post running back to the right and the butterfly back on it. If the earring drops or dangles, both hang straight down, every link and stone in the same order on each.",
  },

  // ── Pendants ──
  {
    id: "pendant-front",
    category: "pendant",
    label: "Front",
    camera:
      "FRONT VIEW — the pendant hanging straight and facing the camera head-on, centred, its chain rising from the bail or loops up towards both top corners of the frame.",
  },
  {
    id: "pendant-side",
    category: "pendant",
    label: "Side",
    camera:
      "SIDE VIEW — the pendant turned 90° into a true side profile, showing the depth of the setting and gallery, how far the stones stand off the back plate, the bail, and the chain rising up out of the frame.",
  },
];

/** Per kind of piece: what it is called in the prompt, how it is framed, and which photos are enough to start from. */
const CATEGORIES = {
  ring: {
    piece: "piece of jewellery",
    framing: "The whole piece in frame, centred, nothing cropped.",
    // Side and upright alone show too little of the piece to rebuild it from.
    keyViews: ["three-quarter", "front"],
  },
  bangle: {
    piece: "bangle",
    framing: "The whole bangle in frame, centred, nothing cropped.",
    keyViews: ["bangle-front", "bangle-angle"],
  },
  bracelet: {
    piece: "bracelet",
    framing: "The whole bracelet in frame, centred, nothing cropped, with the same number of links and stones as the photos show.",
    keyViews: ["bracelet-loop", "bracelet-straight", "bracelet-clasp"],
  },
  necklace: {
    piece: "necklace",
    framing: "Centred, with the left and right sides matching.",
    // A close-up hides the length of the chain and the clasp.
    keyViews: ["necklace-full"],
  },
  earrings: {
    piece: "pair of earrings",
    framing: "Both earrings fully in frame, centred as a pair, nothing cropped.",
    keyViews: ["earring-pair", "earring-front-side", "earring-front-angle"],
  },
  pendant: {
    piece: "pendant on its chain",
    framing: "The whole pendant in frame and centred; the chain may run out of the top of the frame.",
    // A side profile hides the face of the pendant.
    keyViews: ["pendant-front"],
  },
};

const CATEGORY_IDS = Object.keys(CATEGORIES);
const VIEW_BY_ID = new Map(VIEWS.map((view) => [view.id, view]));

/** The view ids that belong to one category. */
function viewIdsFor(category) {
  return VIEWS.filter((view) => view.category === category).map((view) => view.id);
}

/** One generated angle: the person's photos as the truth about the piece, this one camera position. */
function buildViewPrompt({ viewId, photoViews = [], notes, category = "ring" }) {
  const view = VIEW_BY_ID.get(viewId) ?? VIEWS[0];
  const kind = CATEGORIES[category] ?? CATEGORIES.ring;
  const photos = photoViews.length
    ? photoViews.map((id, index) => `photo ${index + 1} is its ${(VIEW_BY_ID.get(id)?.label ?? id).toLowerCase()} view`).join(", ")
    : "";

  return [
    `The attached ${photoViews.length > 1 ? "photos show" : "photo shows"} one real ${kind.piece}${photos ? ` — ${photos}` : ""}. Produce a new product photograph of EXACTLY this same piece from a different angle.`,
    view.camera,
    "Keep everything identical to the photos — the same stones with the same shapes, sizes and counts, the same prong count and setting, the same metal colour and finish, the same band profile and details. Do not add, remove, simplify or redesign anything. Where this angle shows a part the photos do not, keep it plain and consistent with what is visible rather than inventing new features.",
    notes ? `Also: ${notes}` : "",
    `Clean white studio background, soft even lighting, a soft natural contact shadow, sharp focus on the whole piece, high-resolution luxury e-commerce product photography. ${kind.framing} Square 1:1 image.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

module.exports = { VIEW_BY_ID, CATEGORIES, CATEGORY_IDS, viewIdsFor, buildViewPrompt };
