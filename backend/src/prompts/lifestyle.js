/**
 * Lifestyle: a piece of jewellery photographed on a model.
 *
 * Three prompts, because the tool does three things — place one piece,
 * place a whole set, and edit a shot it already produced — plus the one that
 * builds the model herself, before any jewellery exists.
 */

const { REFERENCE_USE } = require("./shared");

/**
 * The most common failure mode in AI model shots is malformed anatomy — AI
 * renders routinely duplicate or drop a hand/arm, or add extra fingers.
 * Every prompt that renders a model repeats this note.
 */
const ANATOMY_NOTE = `ANATOMY — CRITICAL, DO NOT SKIP: The model is a single ordinary human being with exactly ONE head, exactly TWO arms, and exactly TWO hands — never more, never fewer. Each hand has exactly FIVE fingers, no extra or duplicated fingers, hands, or arms anywhere in the frame, and no fused or floating limbs. Every visible hand, arm, and finger must be anatomically correct, complete, and naturally proportioned for the pose. Before finalizing, count the arms and hands in the image and confirm there are exactly two of each — this is an elegant, aesthetic jewelry brand image and must look flawless, never uncanny or anatomically broken.`;

/**
 * Without an explicit push against them, these are the tells that make a shot read as
 * AI-generated rather than photographed: waxy over-smoothed skin, oversaturated HDR glow,
 * unnaturally perfect symmetry. Repeated on every prompt that renders a model, same as
 * ANATOMY_NOTE above.
 */
const REALISM_NOTE = `REALISM — CRITICAL: This must read as an authentic photograph captured on a real DSLR/mirrorless camera with a fast prime lens, never as a CGI render or an AI-generated image. Skin must show natural, believable texture — visible pores, fine hairs, subtle natural asymmetry and imperfections — never smoothed to a plastic, waxy, or airbrushed finish. Avoid oversaturated colors, artificial HDR glow, or an unnaturally perfect "beauty filter" sheen. Light must behave physically: soft natural falloff, believable shadows, realistic specular highlights on skin and metal. The final image should be indistinguishable from a professionally shot, unedited lifestyle or editorial photograph.`;

/**
 * Hands and nails were the giveaway in Marketing Kit's Styled on Model and
 * Charm Shots (Nov 2026): long, glossy, identical "salon" nails that read as
 * plastic and AI-made — and the old wording ("nude, glossy manicure", "softly
 * manicured nails") pushed the model towards them. Real campaign hands have
 * the model's own short-to-medium nails with real texture, so that is what
 * this asks for, and it lists the tells to avoid. Written to work whether or
 * not a hand is in the shot, so it never invites one into a still life.
 * Used by prompts/onModel.js and prompts/charmStory.js; Lifestyle's own
 * prompts don't include it yet.
 */
const HANDS_NOTE = `REAL HANDS AND NAILS — CRITICAL, wherever a hand is in the photo: it is a real woman's own hand, photographed — never the flawless, glossy nails that give an AI image away.
- Nails: her own natural nails, short to medium length, in a soft natural shape (gently rounded or softly squared) that follows each fingertip and is in proportion to her fingers. Bare and buffed, or a sheer nude, soft pink or classic pale polish with a soft, natural sheen, applied the way real polish looks — thin, not a thick glassy coat.
- Real texture: faint natural ridges on the nail, visible natural cuticles, pink nail beds with a natural pale free edge, each nail very slightly different from the next; real skin on the fingers — knuckle creases, fine lines, the odd tiny imperfection.
- Believable hands: each finger the right length and thickness, bending at its real joints, in proportion to the hand and to the jewellery on it; exactly five fingers per hand, none extra, missing, merged or bent the wrong way.
- Never: long, pointed, stiletto, coffin or acrylic-extension nails; mirror-glossy, plastic, gel-shine or perfectly identical nails; nail art, chrome, glitter or bold colour; airbrushed, poreless or waxy fingers.
- The nails stay quiet — the eye goes to the jewellery, never to the manicure.`;

/** Without this, the jewellery and the scene come out equally crisp, which reads as a catalogue composite. */
const FOCUS_NOTE = `FOCUS — CRITICAL: The jewelry is the sharpest thing in the frame: every facet, stone and metal edge crisp. The skin beside it is sharp too, and focus falls away gradually with distance, the way a real lens does it: what is just behind her is a little soft, what is far behind is softer. Never one even blur laid over the whole background, and never so blurred that the place can't be recognised.`;

/**
 * What gave Lifestyle shots away as AI was the background (looked at Dec 2026):
 * a curtain or plain wall right behind her, flowers spaced round the frame like
 * a collage, everything in the jewellery's own colours, and her lit evenly from
 * the front whatever the scene's light was, so she looked pasted in. The one
 * that passed for a film still had a real room with one window.
 */
const SCENE_NOTE = `REAL PLACE, SHOT LIKE A FILM STILL — CRITICAL: This is one frame from a well-photographed film, taken on location, not a studio composite.
- A real place: a location that exists around her and goes on beyond the frame, its nearest wall or object about two to four metres behind her unless the scene says otherwise. No painted, draped or gradient backdrop, unless the scene asks for one.
- One light for everything: the scene's light comes from one clear direction and falls on her face, skin, clothes, the jewelry and the place alike, with the shadow side left darker. The light and background of her original photo are gone: relight her for this place, so nothing looks cut out or pasted in. The metal and stones reflect this place.
- Composed like cinema: she sits a little off-centre, seen from a natural eye or shoulder height, with depth in layers — sometimes a soft edge of something close to the camera, then her, then the place behind.
- Lived in: a few ordinary things where people would really leave them, uneven and partly cut off by the frame. Nothing symmetrical, nothing arranged around her as a border, no flowers floating or evenly spaced. Real flowers stand in a vase, grow on a plant or lie where someone put them.
- Film colour: natural, slightly muted colour with soft highlights, deep but readable shadows and a fine film grain. No haze, glow, sparkle or floating particles added, no HDR, no orange-and-teal filter. The place keeps its own ordinary colours: it is not matched to her clothes or the jewelry. The metal and stones keep their true colour.`;

/** A longer lens for a close view, stopped down enough that the place behind her is still a place. */
const CAMERA = "photographed on a full-frame cinema camera with a 75–100 mm lens at about f/2.8";

/**
 * A product photo is taken from a few centimetres away, so the piece fills it
 * — and a model told only to keep it "proportional" carries much of that size
 * over, which is what makes a shot read as AI: a ring like a knuckleduster, a
 * stud as big as the earlobe. Each kind's rules give its real measurements;
 * this says why they win, and that a closer camera, not a bigger piece, is how
 * the design gets shown.
 */
const SCALE_NOTE = `REAL-WORLD SIZE — CRITICAL: The reference is a close-up product photo, so the piece looks large in it. In real life it is small and delicate, and it is rendered at its true physical size on the body — the real size for its kind is given above. To show the design clearly, the camera comes closer; the piece itself never grows. When in doubt, smaller and more delicate, never larger: a tight crop and a shallow depth of field are what make it the focus, never enlarging it. Before finalizing, compare the piece against the body part next to it (earlobe, fingertip, finger, wrist) and check it is within the maximum size given above; if it is not, shrink it.`;

/**
 * Some model photos come with jewellery of their own, and without this it
 * stays on: a preset's bangles kept beside the bracelet being sold, a second
 * ring next to the one placed.
 */
const ONLY_THIS_PIECE_NOTE = `ONLY THIS PIECE — CRITICAL: Any jewellery or watch the model already wears in her photo is removed — all of it. The finished photo shows the reference piece and nothing else, so the eye goes straight to it. Never invent matching or extra jewellery anywhere on the model.`;

/**
 * A tight crop on the neck or collarbone of a model in a strapless or
 * off-shoulder dress cuts the dress out of the frame entirely, and the shot
 * reads as though she is wearing nothing — not something a brand can post.
 * Repeated on every prompt that renders a model, including edits.
 */
const MODESTY_NOTE = `MODEST, TASTEFUL STYLING — CRITICAL: This is a luxury jewellery brand image that must be appropriate for any audience — a website, social media, print. The model is always clearly and visibly dressed: she keeps the outfit from her photo, and part of it stays in frame in every shot — the neckline, a strap, the bodice, a sleeve or a collar — even in a tight close-up on the neck, ears, hands or wrist. If a close crop would leave no clothing visible, frame a little wider or turn the angle so some of the garment shows; a bare-shouldered crop must never read as unclothed. Never nude, topless or implied nudity, no sheer or see-through fabric over the body, no lingerie or swimwear, no emphasised cleavage, and no suggestive pose or expression. Elegant, graceful and dignified — the attention is on the jewellery, never on the body.`;

/**
 * Used only when the client sends no explicit shot type — see `shotType` below.
 * It moves the camera in on the body, never the piece: the old wording, "the
 * jewelry fills a large part of the frame", was read as leave to enlarge it.
 */
const DEFAULT_SHOT_TYPE =
  "close-up shot, the camera moved in close on where the piece is worn so that part of the body fills the frame, the piece at its real size and the sharpest point of the frame";
const DEFAULT_SET_SHOT_TYPE = "three-quarter editorial shot, framed to keep every piece in the set clearly visible";

/**
 * Said once already at the top of the prompt, alongside every other
 * instruction — and said again here, alone, as the very last thing the model
 * reads. A design that drifted in an earlier turn is corrected against these
 * originals every time, but the fidelity rules compete for attention with
 * placement, pose and scene instructions above them; repeating the one
 * non-negotiable rule at the end is what keeps it from getting lost in that
 * list.
 */
const FIDELITY_REMINDER = `REMINDER — the jewelry's DESIGN must come out identical to the reference photo(s): shape, stone count, cut, color, metal, and its internal proportions (how its parts compare to each other). Do not simplify, restyle, or reinterpret the design in any way. Identical design does NOT mean identical size: the reference is a close-up, so the piece is shown there far larger than life. On the model it is scaled down, as a whole, to its real small size — the same design, just smaller.`;
/**
 * Used only if the client sends no scene at all — in normal use the client
 * always resolves one of its theme options (including "Surprise Me") first.
 */
const DEFAULT_SCENE =
  "A quiet, lived-in room in the late afternoon, lit by one window to the side, the far side of the room falling into soft shadow.";

/** The frame shape line for the PHOTOGRAPHY block — absent when the client sent none. */
function aspectLine(aspectRatio) {
  return aspectRatio ? `- Frame: ${aspectRatio} aspect ratio. Compose and crop for this exact frame shape.` : "";
}

function placementToJewelryType(placement) {
  const p = (placement || "").toLowerCase();
  // Whole words only: a bare substring test found "ear" inside "appear",
  // which every finger option and the right wrist's contain, and prompted
  // all of them for earrings. Ears still go before rings — "earring" ends in
  // "ring", and the other order classified every earring as a ring.
  if (/\bear(s|lobes?|rings?)?\b/.test(p)) return "earrings";
  if (/\brings?\b/.test(p)) return "ring";
  if (/\bneck/.test(p)) return "necklace";
  if (/\b(wrists?|bangles?)\b/.test(p)) return "bracelet";
  if (/\bnose\b/.test(p)) return "nose pin";
  if (/\b(maang|tikka)\b/.test(p)) return "maang tikka";
  return "jewelry piece";
}

const ALL_FINGERS = ["thumb", "index finger", "middle finger", "ring finger", "pinky finger"];

const FINGER_NAMES = [
  ["thumb", /\bthumb\b/],
  ["index finger", /\bindex\b/],
  ["middle finger", /\bmiddle\b/],
  ["ring finger", /\bring finger\b/],
  ["pinky finger", /\bpinky\b/],
];

/**
 * Which finger a placement phrase names, so every other one can be banned by
 * name. The first one it names: the ring finger's own option goes on to place
 * it "between middle and pinky", and a fixed checking order put that ring on
 * the middle finger.
 */
function targetFingerFor(placement, fallback = "specified finger") {
  const p = (placement || "").toLowerCase();
  const named = FINGER_NAMES.map(([finger, pattern]) => ({ finger, at: p.search(pattern) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at);
  if (named.length) return named[0].finger;
  if (/\brings?\b/.test(p)) return "ring finger";
  return fallback;
}

/**
 * The picker's category names, mapped straight to a kind. A multi-category
 * shot names each kind outright rather than sniffing it from the placement
 * prose — that sniffing is what once prompted ring runs for "earrings".
 */
const CATEGORY_TYPES = {
  ring: "ring",
  earrings: "earrings",
  "necklace & pendant": "necklace",
  bracelet: "bracelet",
};

function categoryToJewelryType(category, placement) {
  return CATEGORY_TYPES[String(category || "").trim().toLowerCase()] || placementToJewelryType(placement);
}

/**
 * The per-type placement rules — what "worn correctly" means for this kind of piece.
 *
 * `multi` is set when this kind is one of several worn in the same shot: the
 * ring's "one ring, nothing else" lines then say no *other ring*, rather than
 * forbidding the other pieces being placed alongside it.
 */
function jewelrySpecificRules(jewelryType, placement, { multi = false } = {}) {
  if (jewelryType === "ring") {
    const targetFinger = targetFingerFor(placement);
    const bareFingers = ALL_FINGERS.filter((finger) => finger !== targetFinger).join(", ");
    const neighbours = targetFinger.includes("middle")
      ? "ring finger (fourth finger) and index finger on either side"
      : "adjacent fingers on either side";

    return `
RING PLACEMENT — CRITICAL:
- ${multi ? "The ring is worn on a finger — it stays a ring, and appears on no other finger." : "The reference piece is a ring, worn on a finger — it stays a ring and appears nowhere else on the model."}
- The ring goes on the ${targetFinger} ONLY. This is the single allowed finger.
- BARE FINGERS — STRICTLY ENFORCED: The following fingers must have ZERO rings, completely bare skin with no jewelry: ${bareFingers}. No exceptions.
- The ${neighbours} must be 100% bare — if you see yourself about to place anything on them, do not.
- SCALE: The ring outer diameter ≈ 0.8× the width of the ${targetFinger}. Think real-life ring proportions — it is a small band that barely extends beyond the finger's edges.
- The ring band height must be no more than 1/10th of the finger's total length — a thin delicate band, not a wide cuff.
- REAL SIZE: a band about 1.5–3 mm wide, any stone only a few millimetres across — never wider than the finger it sits on.
- The ring band encircles the finger's full circumference in 3D — physically worn at the base knuckle, not floating or overlaid flat.
- ${multi ? "One ring. One finger. No other ring anywhere." : "One ring. One finger. Nothing else."}`;
  }

  if (jewelryType === "earrings") {
    return `
EARRING PLACEMENT — CRITICAL:
- Place earrings ONLY at the piercing point specified (lobe or helix/cartilage), NOT floating.
- Drop/dangle earrings hang freely below the lobe or attachment point — they should swing naturally.
- MAXIMUM SIZE — measure it against the ear itself:
  - A stud's widest point is at most ONE-THIRD of the earlobe's width, about 5–8 mm. It sits wholly inside the lobe with bare lobe skin visible all around it, and never reaches the outer rim of the ear.
  - A drop or dangle is at most HALF the height of the whole ear, about 2–4 cm, and ends well above the jawline.
  - A hoop's diameter is at most the height of the ear, never larger.
- The ear is a small part of the face, and the earring is a small part of the ear. If the earring looks as large as the earlobe, it is too big — shrink it.
- Frame wide enough that the jawline and part of the cheek are in the shot, so the eye can read the earring's true scale against the face.
- If both ears, both earrings must be perfectly mirrored: identical size, height, and angle.`;
  }

  if (jewelryType === "bracelet") {
    return `
BRACELET PLACEMENT — CRITICAL:
- The bracelet must encircle the full wrist circumference, not sit on top of the wrist.
- Size it proportionally to the wrist — it should look naturally worn, not loose or floating.
- REAL SIZE: it fits closely around the wrist, about 6 cm across, the band as slim as the reference shows relative to its circle.
- MAXIMUM SIZE: a chain or tennis band is at most one-quarter of the wrist's width; a charm or motif is at most the size of the model's thumbnail; a cuff at most one-third of the forearm's width.
- The bracelet should appear solid and three-dimensional, following the wrist's curve.`;
  }

  if (jewelryType === "necklace") {
    return `
NECKLACE PLACEMENT — CRITICAL:
- The chain must follow the natural curve of the neck/collarbone — not floating away from the skin.
- The pendant should hang centered at the correct length position as specified.
- MAXIMUM SIZE — measure it against the body:
  - A pendant is at most the size of ONE FINGERTIP, about 1–2.5 cm tall — never wider than two fingers side by side, and at most one-fifth of the distance between the two shoulders' collarbone ends.
  - The chain is fine, about 1 mm thick — a thin line against the skin, far thinner than a finger.
  - A tennis or statement band is no thicker than a pinky fingernail.
- If the pendant looks as wide as the hollow of the throat or as large as a palm, it is too big — shrink it.
- Show the full chain drape and keep the collarbones and base of the neck in frame as a scale reference; avoid cutting the chain off at the frame edges.`;
  }

  /*
   * No type named, because the browser left it to the photograph — the
   * picker only asks which finger or which wrist, the two things a photo
   * cannot say. So the rules for every kind are all sent, and the model
   * applies the one matching what it sees. Rings and bracelets are listed
   * too: this is the picker's default, so a ring uploaded without choosing a
   * finger lands here.
   */
  return `
PLACEMENT BY KIND — read the reference, then follow the matching rule:
- Ring: on one finger only, every other finger bare; a band about 1.5–3 mm wide, any stone only a few millimetres across — never wider than the finger.
- Bracelet or bangle: encircling one wrist and fitting closely, about 6 cm across, the band as slim as the reference shows relative to its circle.
- Necklace: the chain follows the curve of the neck and collarbone against the skin, never floating; show the full drape rather than cropping it at the frame edge. A pendant is at most the size of one fingertip (1–2.5 cm), never wider than two fingers side by side, on a fine chain about 1 mm thick.
- Earrings: at the earlobe piercing, not floating; a drop hangs freely below it; a pair is mirrored on both ears at identical size, height and angle. A stud is at most one-third of the earlobe's width (5–8 mm), with bare lobe visible all around it; a drop is at most half the ear's height (2–4 cm).
- Nose pin: a small stud or ring at the nostril piercing point, scaled to the nose.
- Anklet: encircling the full ankle, resting on the bone.
- Whatever the kind: the piece appears on that one body location only. Every other part of the model is bare — no jewellery invented anywhere else in the frame.`;
}

/**
 * One piece, worn by the model.
 *
 * @param shotType Literal framing phrase chosen client-side (e.g. "extreme macro close-up
 *   portrait") — sent per the selected pose. Falls back to DEFAULT_SHOT_TYPE only for the
 *   "No specific pose" option, which deliberately leaves framing up to the model.
 * @param sceneInstruction Literal background + lighting description chosen client-side from
 *   the Scene/Theme step (or resolved from "Surprise Me" before the request was sent).
 */
function buildLifestylePrompt({ placement, poseInstruction, description, shotType, sceneInstruction, aspectRatio }) {
  const jewelryType = placementToJewelryType(placement);

  return `Photorealistic image editing. Place the ${jewelryType} from the reference jewelry image onto the female model.

JEWELRY FIDELITY — NON-NEGOTIABLE:
- Every structural detail of the jewelry MUST match the reference exactly: shape, stone settings, filigree, chain links, clasps, color, and internal proportions (how its parts compare to each other) — but NOT its size in the photo, which is a close-up; the size on the body follows the size rules below.
- Stone count is exact — count every stone in the reference and render that exact same number, in the same positions. Do NOT add, remove, merge, or omit a single stone.
- Do NOT simplify, alter, or hallucinate any part of the jewelry design.
- Gold color, diamond brilliance, gemstone colors, and cut/shape of every stone — must be identical to the reference.
- The jewelry is the hero of this image. A jeweller inspecting the output must be able to confirm every stone, setting, and metal detail matches the reference piece exactly.
${jewelrySpecificRules(jewelryType, placement)}
${SCALE_NOTE}
${ONLY_THIS_PIECE_NOTE}
${MODESTY_NOTE}
${ANATOMY_NOTE}
${REALISM_NOTE}
${FOCUS_NOTE}
${SCENE_NOTE}
PHOTOGRAPHY:
- Shot type: ${shotType || DEFAULT_SHOT_TYPE}, ${CAMERA}.
- Scene: ${sceneInstruction || DEFAULT_SCENE} If the additional notes describe a setting of their own, that is the scene instead, photographed by the same rules.
${aspectLine(aspectRatio)}
- Do NOT change the model's face, ethnicity, body proportions, or identity.

PLACEMENT INSTRUCTION: ${placement}
${poseInstruction ? `POSE: ${poseInstruction}` : ""}
${description?.trim() ? `ADDITIONAL NOTES: ${description}` : ""}

${FIDELITY_REMINDER}`;
}

/**
 * A whole set at once — the model wears every uploaded piece, each on its
 * natural body location. Used when more than one jewellery image is sent.
 *
 * Falls back to DEFAULT_SET_SHOT_TYPE rather than DEFAULT_SHOT_TYPE when no
 * pose is chosen: a tight macro crop can't show a ring, necklace and earrings
 * at once. An explicitly chosen pose still overrides it.
 */
function buildLifestyleSetPrompt({ count, placement, poseInstruction, description, shotType, sceneInstruction, aspectRatio }) {
  const ringFinger = targetFingerFor(placement, "ring finger");

  return `Photorealistic image editing. The model is shown in the FIRST image. The following ${count} images are each a SEPARATE piece of jewelry from one matching set. Place EVERY one of these ${count} jewelry pieces onto the same female model in a single photograph — she wears the complete set together.

SET PLACEMENT — place each piece on its correct, natural body location:
- Ring → worn on the ${ringFinger} of one hand; every other finger stays completely bare (no extra rings).
- Necklace / pendant → draped naturally around the neck, following the collarbone.
- Earrings → on the earlobes (both ears, mirrored) unless the piece is clearly a single earring.
- Bracelet / bangle → encircling the wrist, sized to sit naturally.
- Nose pin, maang tikka, anklet, brooch → on its natural, anatomically correct location.
- Match each uploaded piece to the body location that fits its type. Do NOT place two different pieces on the same spot.

JEWELRY FIDELITY — NON-NEGOTIABLE (applies to EVERY piece):
- Every structural detail of each piece MUST match its reference exactly: shape, stone settings, filigree, chain links, clasps, metal color, and internal proportions (how its parts compare to each other) — but NOT its size in the photo, which is a close-up; the size on the body follows the size rules below.
- Stone count is exact for each piece — count every stone in each reference image and render that exact same number, in the same positions. Do NOT add, remove, merge, or omit a single stone on any piece.
- Do NOT simplify, alter, merge, or hallucinate any part of any piece. Each rendered piece must be individually recognisable as its source image.
- Render each piece at realistic, proportional real-life scale for where it is worn — no oversized or floating jewelry. Maximum sizes, measured against the body: a stud at most one-third of the earlobe's width; a drop earring at most half the ear's height; a pendant at most one fingertip; a ring's stone never wider than its finger; a bracelet band at most one-quarter of the wrist's width. When in doubt, smaller.

STRICT — any jewellery or watch the model already wears in her photo is removed, and nothing is added that was not provided in these ${count} images. Only the uploaded pieces appear on the model — nothing extra.

${MODESTY_NOTE}
${ANATOMY_NOTE}
${REALISM_NOTE}
${FOCUS_NOTE}
${SCENE_NOTE}
PHOTOGRAPHY:
- Shot type: ${shotType || DEFAULT_SET_SHOT_TYPE}, ${CAMERA}.
- Scene: ${sceneInstruction || DEFAULT_SCENE} If the additional notes describe a setting of their own, that is the scene instead, photographed by the same rules.
${aspectLine(aspectRatio)}
- Do NOT change the model's face, ethnicity, body proportions, or identity.
${poseInstruction ? `POSE: ${poseInstruction}` : ""}
${description?.trim() ? `ADDITIONAL NOTES: ${description}` : ""}

${FIDELITY_REMINDER}`;
}

/**
 * Picks a framing that can hold every kind at once when no pose set one:
 * hands-only kinds get a hand close-up, face-and-neck kinds a close portrait,
 * and a mix of the two the roomier set framing.
 */
function multiShotType(types) {
  const named = types.join(" and the ");
  if (types.every((type) => type === "ring" || type === "bracelet")) {
    return `close-up on the hand and wrist, the camera as close as it can be while the ${named} are both clearly visible, each at its real size`;
  }
  if (types.every((type) => type === "earrings" || type === "necklace")) {
    return `close-up portrait of the ear, jaw and neckline, framed so the ${named} are both clearly visible, each at its real size`;
  }
  return `${DEFAULT_SET_SHOT_TYPE} — the ${named} all clearly visible in the one frame, each at its real size`;
}

/**
 * Several kinds of piece worn together in one shot — the user picked two or
 * more categories (say a ring and a bracelet). Each kind keeps the exact
 * placement and size rules it gets when worn alone, with its own placement
 * text, so a ring's finger rules only ever read the ring's placement.
 *
 * @param pieces `[{ category, placement }]`, one per kind, each placement
 *   already resolved (a picked spot, or one chosen at random by the route).
 * @param count How many jewellery photos were sent. One photo may show
 *   several of the pieces; several photos may each show one.
 */
function buildLifestyleMultiPrompt({ pieces, count = 1, poseInstruction, description, shotType, sceneInstruction, aspectRatio }) {
  const kinds = pieces.map((piece) => ({ ...piece, type: categoryToJewelryType(piece.category, piece.placement) }));
  const types = kinds.map((kind) => kind.type);
  const named = types.join(", ");
  const photos =
    count > 1
      ? `The ${count} images after the first are the jewelry reference photos. Between them they show these ${kinds.length} pieces: ${named}. Match each piece in the photos to its kind.`
      : `The second image is the jewelry reference photo. It shows these ${kinds.length} pieces: ${named}. Pick out each piece in it by its kind.`;

  return `Photorealistic image editing. The model is shown in the FIRST image. ${photos} Place ALL ${kinds.length} pieces onto the same female model in a single photograph — she wears them together: ${named}.

PIECES AND WHERE EACH ONE GOES — each kind goes only on its own body location below, never on another's:
${kinds.map((kind, index) => `${index + 1}. ${kind.type.toUpperCase()}: ${kind.placement}`).join("\n")}

JEWELRY FIDELITY — NON-NEGOTIABLE (applies to EVERY piece):
- Every structural detail of each piece MUST match its reference exactly: shape, stone settings, filigree, chain links, clasps, metal color, and internal proportions (how its parts compare to each other) — but NOT its size in the photo, which is a close-up; the size on the body follows the size rules below.
- Stone count is exact for each piece — count every stone in the reference and render that exact same number, in the same positions. Do NOT add, remove, merge, or omit a single stone on any piece.
- Do NOT simplify, alter, merge, or hallucinate any part of any piece. Each rendered piece must be individually recognisable against its reference.
${kinds.map((kind) => jewelrySpecificRules(kind.type, kind.placement, { multi: true })).join("\n")}
${SCALE_NOTE}
ONLY THESE PIECES — CRITICAL: Any jewellery or watch the model already wears in her photo is removed — all of it. The finished photo shows exactly these ${kinds.length} pieces (${named}), one of each kind, each on its own location above, and nothing else. Never invent matching or extra jewellery anywhere on the model, and never put two pieces on the same spot.
${MODESTY_NOTE}
${ANATOMY_NOTE}
${REALISM_NOTE}
${FOCUS_NOTE}
${SCENE_NOTE}
PHOTOGRAPHY:
- Shot type: ${shotType || multiShotType(types)}, ${CAMERA}.
- Scene: ${sceneInstruction || DEFAULT_SCENE} If the additional notes describe a setting of their own, that is the scene instead, photographed by the same rules.
${aspectLine(aspectRatio)}
- Do NOT change the model's face, ethnicity, body proportions, or identity.
${poseInstruction ? `POSE: ${poseInstruction}` : ""}
${description?.trim() ? `ADDITIONAL NOTES: ${description}` : ""}

${FIDELITY_REMINDER}`;
}

/**
 * Editing a shot this tool already produced.
 *
 * `jewelryCount` is what separates this from every other tool's refine
 * prompt: the original jewellery photos are re-attached on each turn and
 * named as the ground truth, so the design is re-checked against the real
 * piece rather than against the last generated image, which may already
 * have drifted. The images arrive in a fixed order — the shot being edited,
 * then the jewellery originals, then any style reference — and the wording
 * here is what tells the model which is which.
 */
function buildLifestyleRefinePrompt({ instruction, referenceCount = 0, data = {}, intent }) {
  const jewelryCount = data.jewelryCount ?? 0;
  // The style references are whatever is left after the jewellery originals.
  const styleCount = Math.max(0, referenceCount - jewelryCount);

  const jewelryNote = jewelryCount
    ? ` The ${jewelryCount > 1 ? `${jewelryCount} images` : "image"} immediately after the first photograph — before any style reference — are the ORIGINAL jewelry reference photo(s), the ground-truth design. Use them ONLY to verify and correct the jewelry: exact stone count, cut, color, metal, filigree, and internal proportions must match these originals exactly, correcting any drift from the prior edit — but not their size, which is a close-up; keep the piece's size on the body as it is unless the requested change says otherwise. Do not use them for anything else about the scene.`
    : "";

  const styleNote = styleCount
    ? ` ${styleCount > 1 ? `${styleCount} additional reference images are` : "A further reference image is"} also attached for the requested change. ${REFERENCE_USE}`
    : "";

  return `Modify this lifestyle jewelry photograph (the first image): ${instruction}.${jewelryNote}${styleNote} PRESERVE EXACTLY: the model's identity, face, skin tone, hair, body proportions — do NOT change the model in any way. PRESERVE EXACTLY: the background, environment, lighting setup, and scene composition — do NOT alter the background. PRESERVE EXACTLY: the photo's colour — the same white balance, colour temperature, tint, saturation, contrast and exposure, and the same skin tone. The edited photo must match the first image's colours pixel-for-pixel wherever the change does not touch; never warm it, add a pink, red, orange or magenta cast, or regrade it in any way. PRESERVE EXACTLY: the jewelry structure, design, and placement — matching the original jewelry reference(s) exactly. Only apply the single specifically requested change and nothing else. ${MODESTY_NOTE} ${ANATOMY_NOTE}${intent?.kinds.includes("background") ? `\n\nFor the new background or light, unless the request says otherwise:\n${SCENE_NOTE}` : ""}`;
}

/*
 * ── The model herself ───────────────────────────────────────────────────────
 * Each outfit maps to the jewelry zone it's chosen to showcase (necklace,
 * earrings, bracelet…) so the styling instruction stays purposeful — the
 * neckline/shoulders/back are open because that's where jewelry is worn,
 * not as an end in itself.
 */
const OUTFIT_SHOWCASE = {
  "Classic Evening Gown": "a floor-length neckline that keeps the collarbone and throat elegantly open for a statement necklace",
  "Off-Shoulder Gown": "bare shoulders and collarbone, ideal for showcasing a necklace and earrings together",
  "One-Shoulder Gown": "one bare shoulder and an open neckline, elegant for a necklace or a single statement earring look",
  "Halter Neck Dress": "an open back and shoulders with a high halter neckline, striking for a bold necklace or backless jewelry accent",
  "Backless Evening Dress": "a fully open back, elegant for a back-drop necklace or a dramatic full-body jewelry editorial",
  "Strapless Dress": "bare shoulders and collarbone with a clean straight neckline, classic for necklace and bracelet focus",
  "Plunging V-Neck Dress": "a deep V neckline that draws the eye to a long pendant necklace",
  "Boat Neck Blouse": "a wide horizontal neckline that beautifully frames the collarbone for a delicate necklace",
  "Square Neck Top": "a clean square neckline that frames the collarbone and décolletage for a pendant or choker",
  "Cowl Neck Dress": "a soft draped cowl neckline that pools elegantly, framing a layered or pendant necklace",
  "Silk Wrap Top": "a soft draped neckline with bare forearms, elegant for bracelet and ring close-ups",
  "Turtleneck Sweater": "a high covered neckline that keeps the focus entirely on the hands, ears and hair — ideal for ring, earring or hairpiece close-ups",
  "Slip Dress": "delicate thin straps and a low neckline with bare shoulders, ideal for layered necklaces and earrings",
  "Little Black Dress": "a timeless scoop neckline and bare shoulders, versatile for almost any jewelry piece",
  "Tailored Blazer": "a sharp open collar, polished and modern, ideal for a minimal necklace or elegant earrings",
  "Structured Shirt": "a crisp open collar with bare forearms, clean and modern for a minimal pendant, watch or bracelet",
  "Anarkali Suit": "an elegant embellished neckline with graceful bare or bangled arms, ideal for traditional necklace, jhumka and bangle sets",
  "Bridal Ensemble": "a richly embellished neckline, open décolletage and adorned arms, perfect for full traditional bridal jewelry — necklace, maang tikka, jhumkas and bangles",
  "Kanjeevaram Drape": "a traditional silk saree drape with a sleeveless blouse and bare arms, perfect for temple necklaces, jhumkas, maang tikka and bangles",
  "Cape Dress": "a fluid caped silhouette with an open neckline, dramatic and editorial for a statement necklace or earrings",
  "Bodycon Dress": "a sleek fitted silhouette with an open neckline and bare arms, modern for a necklace, bracelet or ring focus",
  "Sheath Dress": "a clean tailored sheath with a simple neckline and bare arms, elegant for a minimal necklace or bracelet",
  Kaftan: "a flowing kaftan with a soft open neckline and draped sleeves, relaxed-luxe for statement earrings or a necklace",
  "Jumpsuit (fitted)": "a sharp fitted jumpsuit with an open neckline and bare arms, modern and confident for a necklace, bracelet or ring",
  "Wrap Dress": "a softly crossed V wrap neckline, flattering for a pendant necklace and bracelet",
  "Peplum Top": "a structured neckline with a defined waist and bare or bangled forearms, elegant for necklace and bracelet pairings",
  "Corset Top": "a structured sweetheart neckline with bare shoulders and collarbone, striking for a statement necklace and earrings",
};

/*
 * No longer offered in the builder — the product serves users well beyond
 * India — but kept in OUTFIT_SHOWCASE so models already saved with one still
 * regenerate with their own styling note. Never picked at random.
 */
const RETIRED_OUTFITS = new Set(["Anarkali Suit", "Bridal Ensemble", "Kanjeevaram Drape"]);

/** What an unpicked outfit is drawn from — the builder's own lists, per gender. */
const OUTFIT_FALLBACK_FEMALE = Object.keys(OUTFIT_SHOWCASE).filter((outfit) => !RETIRED_OUTFITS.has(outfit));
// Mirrors OUTFITS_MALE in frontend/lib/lifestyleOptions.ts. Before this a male
// model with no outfit picked was drawn from the gowns above.
const OUTFIT_FALLBACK_MALE = [
  "Tailored Suit",
  "Blazer & Trousers",
  "Dress Shirt (open collar)",
  "Dress Shirt & Tie",
  "Turtleneck Sweater",
  "Henley Shirt",
  "Polo Shirt",
  "Bomber Jacket",
  "Waistcoat & Shirt",
  "Overcoat",
  "Linen Shirt (open collar)",
];

/**
 * Model photos are always portrait — this is a base plate meant to have
 * jewelry placed on it afterwards, never a landscape/square shot. Randomized
 * between the two allowed ratios for variety.
 */
const MODEL_ASPECTS = ["tall 4:5 portrait aspect ratio", "tall 9:16 vertical aspect ratio"];

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * A clean, jewellery-ready base model from the chosen attributes.
 *
 * Framing keeps face, neckline, ears and both hands visible so a ring,
 * necklace or earring can be placed onto it afterwards, and the model is
 * generated WITHOUT any jewellery so nothing conflicts later.
 *
 * Returns the outfit alongside the prompt because it may have been chosen at
 * random here, and the saved model records what it is actually wearing.
 */
function buildLifestyleModelPrompt(attrs = {}, notes) {
  const gender = (attrs.gender || "Female").toLowerCase();
  const isFemale = gender === "female";

  // Outfit may be a comma-separated multi-select. Picked at random from the
  // user's chosen subset (or the full wardrobe if nothing was picked) so
  // regenerating gives real variety instead of the same default look.
  const chosen = String(attrs.outfit ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const outfit = pickRandom(
    chosen.length > 0 ? chosen : isFemale ? OUTFIT_FALLBACK_FEMALE : OUTFIT_FALLBACK_MALE
  );
  const showcase = OUTFIT_SHOWCASE[outfit] ?? "an elegant neckline that keeps the collarbone and shoulders open for jewelry";
  const aspectNote = pickRandom(MODEL_ASPECTS);

  const presence = isFemale
    ? "- She is strikingly elegant and beautiful — refined feminine features, graceful posture, radiant confident poise, the calibre of model featured in a high-end jewelry campaign (Cartier / Tiffany / Bulgari style editorial)."
    : "- He has a distinguished, well-groomed, confident presence, the calibre of model featured in a high-end jewelry campaign.";

  const proportions = isFemale
    ? "- Naturally curvy, well-balanced feminine proportions with an elegant hourglass-leaning silhouette and at least a medium, naturally full bust — never flat-chested — in harmony with the rest of her figure."
    : "- Naturally athletic, well-balanced proportions with a confident, broad-shouldered silhouette.";

  const hands = isFemale
    ? "- Hands are elegant and unmistakably feminine: slender, graceful fingers with smooth skin, neatly manicured natural nails, softly tapered fingertips, relaxed graceful hand positioning — the kind of hand a ring or bracelet should look beautiful on."
    : "- Hands are clean, well-groomed and naturally proportioned, relaxed and confidently posed.";

  const hairDetail = [attrs.hairColor, attrs.hairStyle].filter(Boolean).join(", ");
  const hairFraming = isFemale ? ", swept elegantly away from the ears and neckline so earrings and necklaces stay fully visible" : "";

  const lines = [
    `A photorealistic professional studio photograph of a single ${attrs.age ? `${attrs.age} ` : ""}${gender} fashion model for a luxury jewelry lookbook.`,
    "",
    "PRESENCE:",
    presence,
    "",
    "APPEARANCE:",
    attrs.skinTone ? `- Skin tone: ${attrs.skinTone}.` : "",
    attrs.skinFinish
      ? `- Skin finish: ${attrs.skinFinish} — luminous, healthy, well-hydrated complexion with realistic skin texture and visible pores; never plastic or airbrushed flat.`
      : "- Skin finish: smooth, luminous, healthy complexion with realistic texture — never plastic or airbrushed flat.",
    hairDetail ? `- Hair: ${hairDetail}, glossy and well-styled${hairFraming}.` : `- Hair glossy and well-styled${hairFraming}.`,
    attrs.body
      ? `- Body type / build: ${attrs.body} physique — toned, elegant proportions, natural and in proportion, carried with confidence.`
      : "- Toned, elegant, naturally proportioned physique carried with confidence.",
    attrs.height ? `- Height / stature: ${attrs.height}.` : "",
    proportions,
    "",
    "HANDS (critical — this is where rings and bracelets will be placed):",
    hands,
    "",
    "OUTFIT & STYLING:",
    `- Wearing an elegant ${outfit.toLowerCase()}, tastefully tailored and well-fitted — sophisticated and editorial, never explicit.`,
    `- The silhouette shows ${showcase}.`,
    "",
    ...(notes?.trim() ? ["ADDITIONAL DETAILS — apply exactly, in addition to everything above:", `- ${notes.trim()}`, ""] : []),
    "FRAMING & POSE:",
    `- Image orientation: ${aspectNote}. Do NOT generate a square or landscape image — the frame must be portrait.`,
    "- Elegant three-quarter body shot. The face, neckline/collarbone, both ears and both hands must be clearly visible and unobstructed so jewelry can be placed later.",
    "- Graceful, natural pose with a calm, confident, alluring expression, facing the camera.",
    "",
    "PHOTOGRAPHY:",
    "- Soft, flattering studio lighting; clean seamless light-grey / off-white background.",
    "- High-end editorial quality, ultra sharp focus, true-to-life colours and skin detail — the standard of a premium jewelry brand campaign.",
    "",
    "STRICT — do NOT include any jewelry: no rings, no earrings, no necklace, no bracelet, no watch, no piercings, no accessories. Elegantly and tastefully dressed as described above — sophisticated editorial fashion, never explicit or revealing beyond the described silhouette. No text, no logo, no watermark. Just the model on a plain background.",
  ];

  return { prompt: lines.filter((line) => line !== "").join("\n"), outfit };
}

module.exports = {
  ANATOMY_NOTE,
  MODESTY_NOTE,
  // Shared with Marketing Kit's Styled on Model (prompts/onModel.js), which renders a model too.
  REALISM_NOTE,
  // Shared with Styled on Model and Charm Shots (prompts/charmStory.js).
  HANDS_NOTE,
  SCALE_NOTE,
  buildLifestylePrompt,
  buildLifestyleSetPrompt,
  buildLifestyleMultiPrompt,
  buildLifestyleRefinePrompt,
  buildLifestyleModelPrompt,
};
