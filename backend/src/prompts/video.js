/**
 * Image to Video: an existing photograph animated, never redesigned.
 *
 * Each camera and mood preset carries both what the user is shown
 * (`description`) and what the model is sent (`value`). The frontend renders
 * the first; only the second ever leaves this process. Or the user writes the
 * whole clip themselves (SCRIPT_CAMERA) and neither preset applies.
 */

/**
 * Every preset except Macro Sparkle explicitly keeps the whole piece in
 * frame. Left implicit, Veo drifts into a crop that cuts the piece in half —
 * which for a product video is the one unusable outcome.
 */
const CAMERA_STYLES = [
  {
    id: "orbit",
    label: "Slow 360° Orbit",
    description: "One complete turntable revolution — front, side, back, side, home. Loops seamlessly.",
    /*
     * Spelled out to the point of pedantry because the obvious phrasing
     * does not work. Asked for "a 360-degree orbit", Veo reads the number
     * as a style of movement rather than an amount and delivers a pretty
     * drift of thirty or forty degrees. What makes it complete the turn is
     * stating the revolution as a budget with a start, a rate and an end:
     * one revolution, constant speed, last frame back at the first.
     *
     * A turntable (piece rotating, camera locked) rather than a true camera
     * orbit, which is also how a real jewellery 360 is shot: the background
     * and lighting hold still, so the only thing moving is the piece, and
     * the clip loops without a seam.
     */
    value:
      "a jewellery turntable shot: the piece rotates through EXACTLY ONE COMPLETE 360-degree revolution about its own vertical axis over the full length of the clip, at a perfectly constant rotation speed, passing through front, then one side, then the full back, then the other side, and arriving back at the exact starting angle on the final frame so the clip loops seamlessly. The rotation must never pause, reverse, stall, speed up or swing back and forth — it is one continuous turn in a single direction, and by the end every side of the piece has been shown. The camera itself is locked off at a fixed distance and a fixed height, and the background and lighting do not move — only the piece turns. The ENTIRE piece stays fully visible within frame at all times, never cropped",
  },
  {
    id: "push-in",
    label: "Push-In Reveal",
    description: "Starts on the full piece, then eases in slightly closer — the whole design stays in frame throughout.",
    value:
      "a gentle cinematic push-in that starts on a wide framing of the complete piece and moves only moderately closer — the ENTIRE piece must remain fully visible within frame the whole time, never zooming so close that any part of the jewelry leaves the frame",
  },
  {
    id: "pan",
    label: "Elegant Pan",
    description: "The camera glides smoothly side to side across the piece, always showing it in full.",
    value:
      "a slow, smooth horizontal pan across the piece at a fixed distance, catching the light along its length — the ENTIRE piece stays fully visible within frame throughout, never cropped",
  },
  {
    id: "static",
    label: "Static Hero Hold",
    description: "The camera stays perfectly still on the full piece, with only light and reflections moving.",
    value:
      "a locked-off static hero shot at a comfortable distance showing the ENTIRE piece fully in frame, motionless camera, with only subtle realistic light movement across the surface",
  },
  {
    id: "tilt",
    label: "Gentle Tilt Reveal",
    description: "The camera tilts smoothly from top to bottom of the piece, keeping it fully framed.",
    value:
      "a slow, smooth vertical tilt from the top to the bottom of the piece at a fixed distance — the ENTIRE piece stays fully visible within frame throughout, never cropped",
  },
  {
    id: "macro",
    label: "Macro Sparkle (Close-Up)",
    description: "The only close-up option — the lens drifts across the gemstones to show facets and sparkle in fine detail.",
    value:
      "a macro lens drifting slowly across the gemstones for a detailed close-up, catching facet detail and light refraction",
  },
  {
    id: "tabletop",
    label: "Tabletop Reveal",
    description: "An overhead camera descends slowly from directly above — the full piece always in view.",
    value:
      "a top-down tabletop reveal, the camera descending slowly from directly above — the ENTIRE piece remains fully visible within frame throughout, never cropped",
  },
];

/** The camera id that means "film my script": the text describes the clip, in place of a camera and a mood. */
const SCRIPT_CAMERA = "script";
/** The longest script taken — it has to fit Kling's 2,500 characters whole, with the rules around it. */
const SCRIPT_MAX = 1500;

/**
 * Each description states where the light comes from, so the result is
 * predictable, and every value asks for realistic shine — no cartoonish
 * glints or blown-out highlights, just how light behaves on polished metal.
 */
const MOOD_STYLES = [
  {
    id: "studio",
    label: "Luxury Studio",
    description: "Soft, even light from the upper-left on a clean white/grey backdrop — classic catalogue look.",
    value:
      "a clean white/grey studio background, soft diffused key light from the upper-left with gentle fill removing harsh shadows",
  },
  {
    id: "golden",
    label: "Golden Hour",
    description: "Warm, low-angle light from one side on a soft honey-toned backdrop — romantic and warm.",
    value: "a soft honey-toned backdrop with warm, low-angle golden-hour lighting from one side",
  },
  {
    id: "dark",
    label: "Dark Velvet",
    description: "Moody rim light from behind the piece on a deep black backdrop — dramatic and high-contrast.",
    value: "a dramatic deep black velvet background, moody rim/edge lighting from behind the piece for high contrast",
  },
  {
    id: "editorial",
    label: "Bright Editorial",
    description: "Crisp, bright light from directly above on a light backdrop — clean high-fashion energy.",
    value: "a bright, light editorial backdrop with crisp, even lighting from directly above, high-fashion campaign energy",
  },
  {
    id: "lifestyle",
    label: "Soft Lifestyle",
    description: "Soft natural light from a window angle with a warm, gently blurred background.",
    value: "a warm, gently blurred lifestyle background with soft natural window light coming from one side",
  },
  {
    id: "plain-black",
    label: "Plain Black",
    description: "Pure solid black background, soft light from the upper-front — nothing but the piece in frame.",
    value:
      "a pure solid black background with no texture, gradient or props, soft even light from the upper-front so the piece reads clearly against the black",
  },
  {
    id: "plain-white",
    label: "Plain White",
    description: "Pure seamless white background, soft even light from directly above — clean e-commerce look.",
    value:
      "a pure seamless white background with only a soft contact shadow beneath the piece, soft even light from directly above",
  },
];

/**
 * The vision pass that runs before the clip.
 *
 * "Don't change the design" is an instruction Veo cannot check itself
 * against: it has pixels, and no statement of what the piece actually is,
 * so a stone it renders slightly wrong is not a contradiction of anything.
 * Reading the piece into an explicit written spec first, and handing that to
 * Veo alongside the photos, gives it something falsifiable to hold to —
 * "seven round brilliants per shoulder" is a fact a frame can violate.
 *
 * Deliberately NOT the Image to Text prompt (prompts/imageToText.js). That
 * one is tuned to recreate a *photograph*, so it specifies background,
 * lighting and camera — all of which the user has already chosen here
 * through the camera and mood presets, and all of which would fight them.
 * This one is structure only, and is capped: a spec that runs longer than
 * the direction around it starts to crowd out the camera instruction.
 */
const DESIGN_SPEC_PROMPT = `You are a GIA-certified gemologist examining a piece of jewellery so that it can be reproduced exactly.

Study the photograph(s) and write a precise structural specification of the PIECE ITSELF.

Cover, in this order, only what is actually visible:
• Type and sub-type (solitaire engagement ring, tennis bracelet, drop earring, …)
• Metal: colour and finish of each distinct component; two-tone boundaries
• Centre/primary stone: cut, shape, proportions, length-to-width ratio, orientation, colour
• Setting: type, EXACT prong count, prong tip style, setting height, gallery/basket design
• Halo: present or absent; if present, its shape and the NUMBER of stones
• Accent stones: setting style, shape, how far they run along the band, and the COUNT per side
• Band/shank: profile, taper, width relative to the head, split or solid
• Decorative detail: milgrain, engraving, filigree, cutouts, texture — and exactly where
• Symmetry: whether the piece is bilaterally symmetrical about its vertical axis — i.e. whether the left and right sides are mirror images with matching stone counts and spacing. State this explicitly either way, and if it is NOT symmetrical, name precisely which features differ between the two sides (a bypass or crossover shank, a toi-et-moi pairing, an off-centre stone, detail on one shoulder only).

RULES
— Output only the specification. No preamble, no headings, no bullet points.
— One continuous block of comma-separated factual descriptors.
— State every count as a number. Counts are the detail most often lost.
— Describe ONLY the jewellery. Say nothing about background, lighting, shadows, camera angle, framing or photographic style.
— No evaluative adjectives: not "beautiful", not "elegant", not "stunning".
— Describe only what you can see. Never guess at a detail the photograph does not show.
— The one exception is symmetry, which is a judgement you must make rather than a detail you can read off: decide it from what is visible and say so plainly. "Symmetrical" is a claim that the unphotographed side mirrors the photographed one, so do not make it unless the visible evidence supports it.
— Keep it under 200 words.`;

/**
 * Same pass, told that the photographs are one object rather than several.
 *
 * `labels` names each photograph's angle, in order, when the caller knows it
 * — the page collects Front, Side, Back and Top as separate slots. Worth
 * passing: "the back shows a plain gallery" is a far more useful reading than
 * "one of the photographs shows a plain gallery", and the symmetry judgement
 * this prompt now asks for is only coherent if the model knows which side it
 * is looking at.
 */
function buildDesignSpecPrompt(viewCount = 1, labels = []) {
  const named = Array.isArray(labels) ? labels.filter(Boolean).slice(0, viewCount) : [];

  if (viewCount <= 1) {
    return named.length ? `${DESIGN_SPEC_PROMPT}\n\nNOTE: The photograph is the ${named[0]} view.` : DESIGN_SPEC_PROMPT;
  }

  const angles = named.length === viewCount ? ` They are, in order: ${named.join(", ")}.` : "";

  return `${DESIGN_SPEC_PROMPT}

NOTE: You are given ${viewCount} photographs of ONE SINGLE piece from different angles — not ${viewCount} different pieces.${angles} Combine them into one specification of that one piece, and use the extra angles to describe the sides and back that a single photograph could not show.`;
}

/** Keep shine physically realistic, never over-the-top or fake-looking. */
const REALISTIC_SHINE_CLAUSE =
  "Reflections, sparkle and shine on the metal and gemstones must look physically realistic — natural light behaviour, true to how real polished metal and cut stones catch light — never exaggerated, cartoonish, over-the-top, or blown out.";

/**
 * The entire piece stays in frame. Macro Sparkle is the one intentional
 * exception, and it is opt-in and clearly labelled as such.
 */
const FULL_FRAME_CLAUSE =
  "Unless the chosen camera style is explicitly a close-up, the ENTIRE piece must remain fully visible within the frame for the whole clip — never crop or zoom in so tightly that any part of the jewelry leaves frame.";

const DEFAULT_NEGATIVE_PROMPT =
  "redesigned jewelry, altered structure, extra or missing gemstones, added or removed embellishments, changed proportions, changed stone count, warping, melting metal, morphing or shifting gemstones, extra or duplicated jewelry, distorted proportions, flickering, cropped out of frame, jewelry cut off, over-exaggerated sparkle, cartoonish glints, blown-out highlights, unrealistic lens flare, text, logo, watermark, low quality, blurry";

function cameraValue(id) {
  return (CAMERA_STYLES.find((style) => style.id === id) ?? CAMERA_STYLES[0]).value;
}

function moodValue(id) {
  return (MOOD_STYLES.find((style) => style.id === id) ?? MOOD_STYLES[0]).value;
}

/** The user's script, put last so nothing after it waters it down. The piece itself is not the script's to change. */
function scriptLine(script) {
  return `Film this script exactly, every step in the order written, paced to fit the whole clip. It decides the camera, movement, setting and light; where it doesn't say, keep a clean studio look and a steady camera. It never changes the design of the jewelry. SCRIPT: ${script.trim()}`;
}

/**
 * Animating an existing photo.
 *
 * Opens by forbidding redesign rather than closing with it: this is filming
 * a real piece, and a model that improvises a stone has produced a video of
 * something the jeweller does not sell.
 */
function buildImageAnimationPrompt({ camera, mood, description, viewCount = 1, designSpec, maxLength = null } = {}) {
  const full = buildFullAnimationPrompt({ camera, mood, description, viewCount, designSpec });
  return maxLength && full.length > maxLength
    ? buildCompactAnimationPrompt({ camera, mood, description, viewCount, designSpec, maxLength })
    : full;
}

/**
 * The same instructions said briefly, for a model with a prompt limit (Kling
 * takes 2,500 characters; the full prompt with a spec runs past 3,000). The
 * rules stay — only their reasoning goes — and the spec is the part shortened,
 * at a comma, if even this is too long.
 */
function buildCompactAnimationPrompt({ camera, mood, description, viewCount = 1, designSpec, maxLength }) {
  const multiView = viewCount > 1;
  const scripted = camera === SCRIPT_CAMERA;
  const extra = scripted ? ` ${scriptLine(description)}` : description?.trim() ? ` Also: ${description.trim()}.` : "";
  const build = (spec) =>
    [
      "Film this exact piece of jewellery — never redesign it: the same structure, stone count, stone placement, prongs, metal colour and every detail in every frame.",
      spec ? `The piece is: ${spec.replace(/[\s.,;]*$/, ".")} Every count and shape there is a hard requirement.` : "",
      spec ? "If the spec says the piece is symmetrical, unseen sides mirror the seen ones; if it names asymmetrical features, keep them exactly as described." : "",
      multiView ? `The ${viewCount} reference images are one piece from different angles; film it as one object and match each reference at its angle.` : "",
      scripted ? "" : `Camera: ${cameraValue(camera)}.`,
      scripted ? "" : `Setting & lighting: ${moodValue(mood)}.`,
      `The whole piece stays in frame${scripted ? " unless the script asks for a close-up" : ""}. Realistic shine — never exaggerated sparkle or blown highlights.`,
    ]
      .filter(Boolean)
      .join(" ") + extra;

  const spec = designSpec?.trim() || "";
  let prompt = build(spec);
  if (prompt.length <= maxLength || !spec) return prompt.slice(0, maxLength);
  // Shorten the spec at a comma until the whole prompt fits.
  const room = Math.max(0, spec.length - (prompt.length - maxLength) - 1);
  const cut = spec.slice(0, room);
  const shortSpec = cut.slice(0, Math.max(cut.lastIndexOf(","), 0)).trim();
  prompt = build(shortSpec);
  return prompt.slice(0, maxLength);
}

function buildFullAnimationPrompt({ camera, mood, description, viewCount = 1, designSpec } = {}) {
  const multiView = viewCount > 1;
  const scripted = camera === SCRIPT_CAMERA;
  const spec = designSpec?.trim();

  return [
    "CRITICAL — DO NOT alter the jewelry in any way: this is filming existing jewelry, not redesigning it. Its exact structure, geometry, proportions, stone count, stone placement, prong style, metal colour and every design detail must stay 100% IDENTICAL to the source image in every single frame.",
    /*
     * Placed immediately after the do-not-alter rule and before any
     * direction about movement, because it is the definition that rule
     * refers to — read in the other order it becomes a description of the
     * shot rather than a constraint on the subject.
     */
    spec
      ? `The piece in the photograph(s) is EXACTLY this, and must remain exactly this in every frame: ${spec} Every count, shape and proportion in that specification is a hard requirement — if a frame would show a different number of stones, a different setting, a different band profile or a different metal, that frame is wrong.`
      : "",
    /*
     * What to do about the sides nobody photographed.
     *
     * Most rings are bilaterally symmetrical, and that is a fact the model
     * can use rather than guess around: the side the camera has not seen is
     * the mirror of the side it has. Said explicitly, the unseen half stops
     * being a blank the model fills creatively and becomes something it can
     * derive — which is where an orbit usually loses its stone counts.
     *
     * Conditional on the spec having found symmetry, never assumed. A bypass
     * shank, a toi-et-moi or an off-centre stone is asymmetrical by design,
     * and mirroring one of those would "fix" the piece into something the
     * jeweller does not make — the same redesign this prompt opens by
     * forbidding. So the instruction says to read the specification's verdict
     * and follow it, including the case where it says the piece is not
     * symmetrical.
     */
    spec
      ? "The specification above states whether the piece is bilaterally symmetrical. If it says the piece IS symmetrical: any side or angle the rotation reveals that was not photographed must be the exact MIRROR of its opposite side — the same stone counts, the same spacing, the same prong and detail placement, reflected. Derive that half rather than inventing it. If instead the specification names asymmetrical features, those features must NOT be mirrored or evened out: reproduce them exactly as described, on the side described, and leave the opposite side as the specification says it is."
      : "",
    /*
     * Multi-view runs hand Veo up to three ASSET references, and without this
     * it reads them as three different pieces and cuts between them. Said
     * plainly: they are one object, and the angles are there so the parts the
     * camera swings past are the real ones rather than invented.
     */
    multiView
      ? `The ${viewCount} reference images are ${viewCount} photographed views of ONE SINGLE piece of jewelry — the same physical object from different angles, NOT different pieces. Reconstruct that one piece from all of them and film it as one continuous object: every side the camera reveals must match the corresponding reference view exactly. Never show more than one piece, never cut between the reference images, and never invent an angle that contradicts them.`
      : "",
    `Animate this jewelry product photo into a short cinematic video.${scripted ? "" : ` Camera: ${cameraValue(camera)}.`}`,
    /*
     * Only on the turntable, and only with references: this is the one
     * combination where the extra views have somewhere specific to go. It
     * tells the model the references are not just "the same piece" but the
     * angles the rotation is about to pass through, which is what stops the
     * back half of the turn being invented.
     */
    camera === "orbit" && multiView
      ? `Use the ${viewCount} reference views as the true appearance of the piece at the angles the rotation passes through — as the turn reaches the angle a reference was photographed from, the piece must match that reference. The back of the piece is shown in the references; film that, do not invent it.`
      : "",
    scripted ? "" : `Setting & lighting: ${moodValue(mood)}.`,
    scripted ? "Keep the ENTIRE piece within the frame unless the script asks for a close-up." : FULL_FRAME_CLAUSE,
    REALISTIC_SHINE_CLAUSE,
    scripted
      ? scriptLine(description)
      : "Only add camera motion, light movement and background/atmosphere as described — never redesign, embellish, resize or reposition the jewelry itself.",
    !scripted && description?.trim() ? `Additional direction: ${description.trim()}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/*
 * Verified live against this account: the API rejected anything outside
 * 4–8 seconds as "out of bound" at the time it was tested, so values above
 * that may still be refused server-side depending on model and tier.
 */
const DEFAULT_DURATION = 8;
const MIN_DURATION = 4;
const MAX_DURATION = 15;

/**
 * Veo 3.1 accepts at most 3 ASSET reference images — a fourth is refused —
 * and the SDK is explicit that `image` (first frame) cannot be sent
 * alongside them, so a multi-view run is references-only with no pinned
 * opening frame. This cap is the provider's and cannot be raised here.
 */
const MAX_REFERENCE_IMAGES = 3;

/**
 * How many views a run accepts, which is deliberately larger than what Veo
 * will take as references.
 *
 * The two numbers do different jobs. Veo sees the first three as pictures.
 * Every view, including the rest, is read by the design-spec pass, and that
 * pass has no provider limit — a gallery shot, an underside, a profile all
 * sharpen the written specification that the clip is then held to. So an
 * extra angle is never wasted; it stops being a *reference* and becomes
 * evidence for the spec.
 *
 * Six rather than more: each view is a ~1.3MB base64 JPEG in the queued
 * payload, against a 25mb body limit, and past half a dozen angles of one
 * piece the spec stops getting sharper.
 */
const MAX_VIEWS = 6;

/**
 * What reference mode actually accepts on the Gemini Developer API.
 *
 * Every one of these was learned from a 400: the mode is preview, and the
 * SDK's types happily accept combinations the service rejects with a flat
 * "Your use case is currently not supported", which says nothing about
 * which argument was the problem. So a multi-view run is pinned to the one
 * combination that works, rather than passing the user's picks through and
 * failing minutes later in the queue:
 *
 *   - Fast and Lite do NOT support reference images. Standard only.
 *   - 16:9 only — 9:16 is rejected.
 *   - 8 seconds only — 4s and 6s are rejected.
 *   - 720p only — 1080p is rejected.
 *   - `negativePrompt` is rejected alongside references.
 *   - `image`/`lastFrame` cannot be combined with them.
 *
 * Single-view runs are unaffected and keep the full range of options.
 */
const REFERENCE_MODE = {
  model: "veo-3.1-generate-preview",
  aspectRatio: "16:9",
  resolution: "720p",
  durationSeconds: 8,
  /** Passed verbatim to the API, which wants it lowercase — the SDK's own enum says "ASSET" and is rejected. */
  referenceType: "asset",
};

/**
 * The pinned turntable: a full 360° filmed as quarter-turns between the
 * person's own photos, each pinned as both the first and the last frame of
 * its segment, so every photographed angle is exactly the photograph and the
 * model only animates the turn between two known views (video/turntable.js).
 *
 * Wan 3.0 because a test on one of our own rings showed it is the model that
 * actually lands on the pinned last frame — Kling ended near it, Veo ended on
 * a different angle with an invented split shank, and a quarter-turn that
 * misses its last frame shows as a jump at every join.
 *
 * `angles` are the photos that can be pinned, in the order the piece turns
 * through them; Top and extra views still feed the written specification.
 */
const TURNTABLE = {
  model: "alibaba/wan-3.0",
  angles: [
    { id: "front", label: "Front", degrees: 0 },
    { id: "side", label: "Side", degrees: 90 },
    { id: "back", label: "Back", degrees: 180 },
    { id: "other-side", label: "Other side", degrees: 270 },
  ],
  /** Lengths of the finished loop on offer. */
  lengths: [6, 8, 10, 12, 15],
  defaultLength: 8,
  /** Each segment is generated about as long as its share of the loop, within what Wan accepts. */
  minSegmentSeconds: 2,
  maxSegmentSeconds: 10,
  /** Which way the side nearest the viewer travels. The first is what a client that sends none gets. */
  spins: ["right-to-left", "left-to-right"],
  /** Of the finished loop. Below Wan's own 30, so evening the speed out only ever drops frames, never repeats one. */
  fps: 24,
  /**
   * Draws the studio frames the turn is filmed between (video/keyframes.js).
   * Nano Banana 2.1 because it was the most faithful retoucher in the cleaning
   * bench, and in a test on a bracelet shot from three mismatched heights it
   * redrew the side and back at the front's camera height and lit them alike.
   * 2K is ample: the clip is at most 1080p.
   */
  keyframeModel: "google/gemini-nano-banana-2.1",
  keyframeQuality: "2K",
  /**
   * Reads the photos and checks the drawn frames — which way a side photo
   * faces, whether the back differs from the front, how high the camera was.
   * Google's flagship reasoning model on OpenRouter, called there directly:
   * the app's default text model (Gemini 2.5 Pro) is no longer served on
   * OpenRouter, which is all a 360°'s tenant is sure to have. (Gemini 4 Carbon
   * and Neon are blocked on this account's key; Argon answered.) If it fails
   * the run still films: the stops are planned from the slots, unchecked.
   */
  readerModel: "google/gemini-4-argon",
};

/**
 * One segment of the turntable: from one pinned photo to the next. Said as an
 * amount ("exactly 90 degrees"), never a style, for the same reason the orbit
 * preset is — and the background and light are the photos' own, since both
 * ends of the clip are photographs.
 */
function buildTurntableSegmentPrompt({ from, to, degrees, clockwise = true, designSpec, description, studio = false }) {
  const spec = designSpec?.trim();
  return [
    `Jewellery product turntable shot. The piece turns smoothly on an invisible turntable by exactly ${degrees} degrees, at one constant speed from the first frame to the last, from the ${from.toLowerCase()} view in the first frame to the ${to.toLowerCase()} view in the last frame. It never pauses, eases, reverses or swings back.`,
    /*
     * Always said. Two pinned frames rarely say which way to turn — a piece
     * that looks alike front and back can be reached either way — and a
     * segment that guesses the other way plays as the turn going backwards.
     */
    `Turning direction: ${clockwise ? "clockwise" : "anticlockwise"} as seen from above — the side of the piece nearest the camera moves to the viewer's ${clockwise ? "left" : "right"}, all the way through. It never turns back the way it came, and never repeats views it has already shown.`,
    // The long way round (270 degrees) also joins the two frames, and is what a wrong take films.
    studio ? `It takes the short way, straight from one view to the other: the ${from === "Back" ? "front" : "back"} of the piece never comes round to face the camera.` : "",
    /*
     * Both ends of a studio turn are frames drawn on pure white (see
     * video/keyframes.js), so the backdrop is named as what it is: a model
     * told only "the frames' background" drifted it to a pale grey mid-turn,
     * which pulses at every join.
     */
    studio
      ? "The camera does not move, zoom or tilt. The piece stays centred and the same size, on the same seamless pure white (#FFFFFF) background with the same soft contact shadow and the same soft, even studio light as in the two frames: the background stays perfectly white and still in every frame, and only the piece moves."
      : "The camera does not move, zoom or tilt. The piece stays centred and the same size, on exactly the background and under exactly the lighting of the two frames.",
    `The piece is one rigid object and must stay exactly as it appears in the two frames${spec ? `: ${spec}` : ""}. Every count, shape and proportion is a hard requirement. Nothing is added, removed, redesigned, mirrored or morphed, and anything the turn reveals must agree with both frames.`,
    REALISTIC_SHINE_CLAUSE,
    "No text, no hands, no props, no second piece.",
    description?.trim() ? `Additional direction: ${description.trim()}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/*
 * ── The studio 360°: reading the photos, then drawing the frames to film between ──
 *
 * People's photos of one piece rarely agree: one shot from above, one level
 * with it, one closer, each on its own backdrop under its own light. Pinned
 * as they are, every quarter-turn has to bend one photo into the next — the
 * piece grows, tilts and re-lights mid-turn, which is the "frame disturbance"
 * in those clips. So before anything is filmed the photos are read (what each
 * really shows, whatever its slot says) and redrawn as one matching set of
 * studio frames: one camera, one distance, one light, pure white. The turn is
 * then filmed between frames that already agree. See video/keyframes.js.
 */

/**
 * Which way the piece's front points in a still of the turn, in the order a
 * clockwise turn passes through them — each an eighth (45 degrees) on from the
 * one before.
 */
const FACINGS = [
  "toward the camera",
  "toward the camera and left",
  "left",
  "away and left",
  "away from the camera",
  "away and right",
  "right",
  "toward the camera and right",
];

/** What each photograph can be read as showing — see buildPieceReadingPrompt. */
const PHOTO_SHOWS = [
  "front",
  "side-front-left",
  "side-front-right",
  "back",
  "three-quarter",
  "top",
  "bottom",
  "detail",
  "worn",
  "unclear",
];

/**
 * One vision call, answered as JSON, that replaces the free-text design spec
 * on a studio 360°. Besides the spec it settles what the turn needs: whether
 * the two sides mirror each other (then one side frame, flipped, is the
 * other), whether the back looks like the front (then only half a turn is
 * filmed), how high the camera was (which the frames are scaled by), and what
 * each photograph actually shows — so a top view left in the Back slot is a
 * reference, not a stop the turn has to land on.
 */
function buildPieceReadingPrompt(viewCount = 1) {
  /*
   * Which view everything is judged against: the piece's own front, not
   * whichever photo sits in the Front slot. Photos get added in the wrong
   * order, and a side view taken for the front puts every stop of the turn a
   * quarter out, so the slots aren't mentioned at all.
   */
  const frontIs =
    "the piece's FRONT — the face a buyer looks at first: for a ring lying down, its head facing the camera; for a ring standing upright on its band, the view where the band shows as a full round circle with the head at the top (the thin edge-on view is its side); a pendant's or charm's decorated face; a bracelet's clasp or centrepiece facing the camera; an earring's face. The photographs come in no particular order, so decide where the front is from the piece itself";

  return `You are a GIA-certified gemologist and an experienced jewellery photographer. You are given ${viewCount === 1 ? "a photograph" : `${viewCount} photographs`} of ONE single piece of jewellery, which is about to be filmed turning through a full circle on a turntable.

The turn is judged against ${frontIs}. Study every photograph closely — together they are all the evidence there is of the piece, and the frames of the turn will be drawn from your answer.

Answer with:
• spec — a precise structural specification of the piece itself, so that it can be reproduced exactly. Cover only what is visible, in this order: type and sub-type; metal colour and finish of each component, and any two-tone boundaries; the centre or primary stone (cut, shape, proportions, orientation, colour); the setting (type, EXACT prong count, gallery); a halo (present or not, and the NUMBER of stones); accent stones (setting, shape, how far they run, the COUNT per side); the band, shank, chain or cord (profile, width, link or weave pattern); any clasp or bail; decorative detail (milgrain, engraving, texture) and where it is. One continuous block of comma-separated factual descriptors, every count as a number, nothing about background, light or camera, no evaluative adjectives, under 180 words.
• symmetric — true when the piece's left and right halves, seen from the front, are mirror images of each other (the same stones, counts, spacing and detail on both sides), so that its two side views are mirror images too. False for anything one-sided: a bypass or crossover, a toi-et-moi, an off-centre stone, detail on one side only, or words or initials that can be read on its outside.
• sameFromBehind — true when the piece seen from directly behind looks essentially as it does from the front (most rings standing upright, many pendants and charms). False when the back clearly differs: a clasp, bail, setting, gallery, stones or decoration that face the front only — a bracelet whose clasp faces the camera, for example.
• frontElevation — the camera's height for the turn, as an angle in degrees above the level of the piece: the height of the photograph that shows the front or, when none does, of those that show the piece from around its sides (use about 20 if they are all taken from directly above) — 0 = level with it, 20 = looking slightly down onto it, 45 = well above it, 90 = straight down from above.
• angles — how the piece looks from each of the four stops of the turn, seen from that camera height, worked out from ALL the photographs and from the piece's symmetry: "front"; "side" (turned 90 degrees clockwise seen from above, so the front points to the LEFT of the image); "back" (from directly behind); "otherSide" (the front pointing to the RIGHT). For each, in one to three plain sentences: the outline and proportions from there (how tall, how wide, how far the head, setting or clasp stands out from the band, cord or chain, and how thick that looks), which parts face the camera and which are hidden, and how many stones are visible on each part. Be concrete and consistent with the spec — these descriptions are what an artist will draw the unseen angles from. Where a photograph shows an angle directly, describe what it shows.
• photos — one entry per photograph, in the order given:
  – facing — which way the piece's front points, as seen in this photograph: "toward the camera" (seen face-on), "left" or "right" (seen from the side, with the front at that edge of the image), "away from the camera" (seen from behind: the front is on the far side and the back, inside or underside of it faces you), or one of the directions in between.
  – cameraHeight — how high this photograph's own camera was, in degrees above the level of the turntable the piece rests on: 0 = level with it, 30 = looking somewhat down, 90 = straight down from above, -90 = straight up from below.
  – shows — how this photograph sees the piece, judged against that front: "front"; "side-front-left" (from a side, with the front pointing to the LEFT of this image); "side-front-right" (the front pointing to the RIGHT); "back" (from behind: the front is on the far side and the back, inside or underside of the piece faces the camera, also when the camera looks somewhat down onto it); "three-quarter" (between the front or back and a side); "top" (only from straight above, where neither the front nor the back is seen); "bottom" (only from straight below); "detail" (a close-up of only part of the piece); "worn" (on a person or a hand); or "unclear".
  – whole — true when the whole piece is in this photograph, uncropped, and on its own (not worn or held).`;
}

/** The answer's shape — Gemini's structured-output schema (OpenRouter converts it, see toJsonSchema). */
function PIECE_READING_SCHEMA() {
  const { Type } = require("@google/genai");
  return {
    type: Type.OBJECT,
    properties: {
      spec: { type: Type.STRING },
      symmetric: { type: Type.BOOLEAN },
      sameFromBehind: { type: Type.BOOLEAN },
      frontElevation: { type: Type.INTEGER },
      angles: {
        type: Type.OBJECT,
        properties: {
          front: { type: Type.STRING },
          side: { type: Type.STRING },
          back: { type: Type.STRING },
          otherSide: { type: Type.STRING },
        },
        required: ["front", "side", "back", "otherSide"],
      },
      photos: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            facing: { type: Type.STRING, enum: FACINGS },
            cameraHeight: { type: Type.INTEGER },
            shows: { type: Type.STRING, enum: PHOTO_SHOWS },
            whole: { type: Type.BOOLEAN },
          },
          required: ["facing", "cameraHeight", "shows", "whole"],
        },
      },
    },
    required: ["spec", "symmetric", "sameFromBehind", "frontElevation", "angles", "photos"],
  };
}

const STUDIO_FRAME_BACKDROP =
  "BACKGROUND: flat, pure white (#FFFFFF) from edge to edge, with no gradient, vignette, horizon line, stand, prop, hand or reflection; one soft, light-grey contact shadow directly beneath the piece where it rests.";

/**
 * Even and symmetrical on purpose: a frame lit from one side changes its
 * light as the piece turns, and the far side's frame is often the near
 * side's mirrored (see video/keyframes.js), which would move the light.
 */
const STUDIO_FRAME_LIGHT =
  "LIGHT: soft, even, symmetrical studio light from the front and above, with no strong light from either side and no hard shadows, so the piece looks equally well lit from every side as it turns.";

/** The studio retouch's finish, short — the same no-added-sparkle rule the cleaning prompts hold to. */
const STUDIO_FRAME_FINISH =
  "FINISH: clean, polished metal that keeps its fine natural texture; crisp edges and detail; brilliant, natural stones. No added sparkle, stars, light rays, flares or glow. It must read as a real photograph retouched by a studio, not a render.";

/** The opening frame: the Front photo retouched onto white, camera untouched. */
function buildFrontKeyframePrompt() {
  return [
    "Turn this jewellery photograph into the opening frame of a 360-degree turntable video on a pure white studio backdrop. This is a RETOUCH of the exact piece shown, not a new design.",
    "1. KEEP THE PIECE IDENTICAL: the same design, shape and proportions; every stone, prong, link, weave, engraving and texture exactly as photographed; the same metal colour. Keep the piece's orientation and the camera angle exactly as they are: the camera does not move. If the piece is worn, held or on a stand, remove the person, hand or stand and show the piece alone, at the same angle.",
    "2. FRAMING: the whole piece, centred in the frame, filling about 60% of the frame height, with generous white space all round and nothing cropped.",
    `3. ${STUDIO_FRAME_BACKDROP}`,
    `4. ${STUDIO_FRAME_LIGHT}`,
    `5. ${STUDIO_FRAME_FINISH}`,
  ].join("\n");
}

/**
 * The turned stops, said as amounts and as which way the front points — the
 * same clockwise turn the segment prompt names, so the frames and the motion
 * between them agree on direction.
 */
const TURNED_STOPS = {
  side: {
    degrees: 90,
    name: "SIDE",
    view: "seen from its side, with the part that faces the camera in image 1 now pointing to the LEFT of the frame",
  },
  back: {
    degrees: 180,
    name: "BACK",
    view: "seen from directly behind: the part that faces the camera in image 1 now faces directly away from the camera, on the far side of the piece",
  },
  "other-side": {
    degrees: 270,
    name: "OTHER SIDE",
    view: "seen from its other side, with the part that faces the camera in image 1 now pointing to the RIGHT of the frame",
  },
};

/** How a photograph's view reads in a prompt — PHOTO_SHOWS in words. */
const SHOWS_IN_WORDS = {
  front: "from the front",
  "side-front-left": "from a side",
  "side-front-right": "from a side",
  back: "from behind",
  "three-quarter": "from a three-quarter angle",
  top: "from above",
  bottom: "from below",
  detail: "in close-up",
  worn: "being worn",
  unclear: "from another angle",
};

/** A photograph sent as evidence of the piece, said as what it shows. */
function referenceLine(n, shows) {
  /*
   * A view from above or below says so outright. Given a top view of a
   * bracelet as "for reference", the model drew its back as the top view —
   * the clasp's top edge, a bar and a latch box, where from behind the
   * horseshoe's back face would show.
   */
  if (shows === "top" || shows === "bottom") {
    return `Image ${n} is a photograph of the same piece looking straight ${shows === "top" ? "down from above" : "up from below"}: it shows the piece's ${shows === "top" ? "top" : "underside"}, NOT how it looks from the front, back or side — use it only to understand the piece's shape and depth.`;
  }
  return `Image ${n} is a photograph of the same piece ${SHOWS_IN_WORDS[shows] || SHOWS_IN_WORDS.unclear}, for reference.`;
}

/**
 * What the reading worked out about the piece, for a frame no photograph
 * shows: how it looks from that angle (`guide`, from the reading's `angles`)
 * and the spec, whose counts are what a drawn angle most often loses. With
 * only two photographs these are most of what an unseen angle is drawn from.
 */
function knownLines({ guide, spec, angleName }) {
  return [
    guide ? `- HOW IT LOOKS FROM ${angleName}, worked out from all the photographs: ${guide.trim()}` : "",
    spec ? `- THE PIECE IS EXACTLY: ${spec.trim().replace(/[\s.,;]*$/, ".")} Every count and shape there is a hard requirement.` : "",
  ].filter(Boolean);
}

/** What a failed check found wrong with an earlier attempt, so the next one fixes exactly that. */
function correctionsLine(corrections) {
  return corrections?.trim()
    ? [`- CORRECTIONS: an earlier attempt at this frame got these wrong — make sure every one is right this time: ${corrections.trim()}`]
    : [];
}

/**
 * The opening frame when no photograph shows the front: drawn from the
 * photographs there are (a Side and a Back, say) and the reading's account of
 * the front, at the turn's camera height. Every other frame is then drawn
 * from this one, exactly as from a retouched Front photo.
 *
 * `photos` are what each photograph shows (PHOTO_SHOWS), in the order sent.
 */
function buildDrawnFrontKeyframePrompt({ photos = [], guide, spec, elevation = 20, corrections }) {
  return [
    "These are photographs of ONE piece of jewellery, from different angles:",
    ...photos.map((shows, k) => referenceLine(k + 1, shows)),
    "None of them shows the piece from the front. Create the opening frame of a 360-degree turntable video: this same piece seen from the FRONT.",
    ...knownLines({ guide, spec, angleName: "THE FRONT" }),
    "- THE PIECE: exactly the piece in the photographs — the same design, proportions, stones, prongs, links, weave, texture and metal colour; nothing added, removed or redesigned, and everything visible agrees with every photograph. It rests the same way up as in the photographs, as it would sit on a turntable.",
    `- THE PHOTOGRAPH: the camera looks down onto the piece from about ${Math.round(elevation)} degrees above it. The whole piece is centred, filling about 60% of the frame height, with generous white space all round and nothing cropped.`,
    `- ${STUDIO_FRAME_BACKDROP}`,
    `- ${STUDIO_FRAME_LIGHT}`,
    `- ${STUDIO_FRAME_FINISH}`,
    ...correctionsLine(corrections),
  ].join("\n");
}

/**
 * A turned stop, drawn from the opening frame plus whatever else is known.
 *
 * `inputs` lists the images sent after image 1 (always the opening frame), in
 * order: `{ kind: "frame", stop }` for a frame already drawn, `{ kind: "photo" }`
 * for a photograph of this very angle, `{ kind: "reference", shows }` for any
 * other photograph. Camera, distance, light and backdrop are always image 1's;
 * only the piece's appearance comes from the photographs — and, where none
 * shows this angle, from the reading's `guide` to it and the `spec`.
 * `corrections` is what the check found wrong with an earlier attempt.
 */
function buildTurnedKeyframePrompt({ stop, inputs = [], symmetric = true, elevation = null, guide, spec, corrections }) {
  const target = TURNED_STOPS[stop];
  /*
   * Said in degrees as well as "as image 1": a side photo shot nearly level
   * pulled the drawn side frame down towards its own height — the bracelet's
   * loop came out long and flat beside the front frame's open oval — and no
   * rescaling can mend proportions.
   */
  const height =
    Number.isFinite(elevation) && elevation > 3
      ? ` The camera looks down onto the piece from about ${Math.round(elevation)} degrees above it, exactly as in image 1 — keep that view even where a photograph was taken from lower or higher, so the piece shows as much of its top as it does in image 1.`
      : " The camera is level with the piece, exactly as in image 1 — keep that view even where a photograph was taken from higher up.";
  const hasPhoto = inputs.some((input) => input.kind === "photo");
  const lines = inputs.map((input, k) => {
    const n = k + 2;
    if (input.kind === "frame") {
      const done = TURNED_STOPS[input.stop];
      return `Image ${n} is the finished frame after it has turned ${done.degrees} degrees: its ${done.name} view, ${done.view}.`;
    }
    if (input.kind === "photo") {
      return `Image ${n} is a photograph of the same piece from this very angle: take the piece's appearance here from it. It may have been taken from a different height or distance, on another background or under other light — none of that carries over.`;
    }
    return referenceLine(n, input.shows);
  });

  const unseen =
    stop === "back"
      ? "No photograph shows this angle, so work out how the piece looks from behind from all the images: its outline is close to the mirror image of its outline in image 1, now showing the back faces of the parts that face the camera in image 1. Parts that would be hidden from behind stay hidden, and nothing is added that the images do not support."
      : symmetric
        ? "No photograph shows this angle, so work it out from the images: the piece is symmetrical, so this side is the exact mirror image of the opposite side."
        : "No photograph shows this angle, so work it out from the images, keeping every one-sided detail on the side where it really is.";

  return [
    "Image 1 is the finished opening frame of a 360-degree turntable video of a piece of jewellery: its FRONT view.",
    ...lines,
    `Create the frame of the same video after the piece has turned exactly ${target.degrees} degrees on the turntable (clockwise, seen from above): the piece ${target.view}.`,
    ...knownLines({ guide, spec, angleName: `THIS ANGLE (${target.name})` }),
    `- THE PIECE: exactly the same piece — the same design, proportions, stones, prongs, links, weave, texture and metal colour as in the other images; nothing added, removed or redesigned, and everything visible agrees with every image.${hasPhoto ? "" : ` ${unseen}`} It rests on the turntable exactly as in image 1 — the same way up, at the same tilt — and has only turned about its vertical axis.`,
    `- THE PHOTOGRAPH is exactly image 1's: the same camera height and the same downward angle onto the piece, the same distance — the piece at the same scale as in image 1 — centred in the frame, on the same pure white background, under the same soft even light, with the same kind of soft contact shadow. Only the piece has turned; the camera has not moved.${height}`,
    `- ${STUDIO_FRAME_FINISH}`,
    ...correctionsLine(corrections),
  ].join("\n");
}

/**
 * The check on each drawn frame before any filming, against the person's own
 * photographs — the only truth about the piece. A side frame that faces the
 * wrong way films as the turn going backwards, and a frame that redesigned
 * the piece films as it morphing; both are far cheaper to catch on a still.
 * `problems` says exactly what is wrong, and goes back into the redraw as
 * corrections (buildTurnedKeyframePrompt), so the second attempt is aimed.
 *
 * Images: for a turned stop, the front frame, then the frame being checked;
 * for a drawn front, just that frame. The photographs follow, `photos` saying
 * what each shows.
 */
function buildKeyframeCheckPrompt({ stop, photos = [] }) {
  const drawnFront = stop === "front";
  const checked = drawnFront ? 1 : 2;
  const target = TURNED_STOPS[stop];
  return [
    drawnFront
      ? "Image 1 is a drawn frame meant to show a piece of jewellery from the FRONT, as the opening frame of a 360-degree turntable video."
      : `Image 1 is the FRONT frame of a 360-degree turntable video of a piece of jewellery. Image 2 is a drawn frame meant to show the same piece after it has turned ${target.degrees} degrees on the turntable (clockwise, seen from above), from the same camera: ${target.view}.`,
    ...photos.map((shows, k) => `Image ${checked + 1 + k} is a photograph of the real piece ${SHOWS_IN_WORDS[shows] || SHOWS_IN_WORDS.unclear}.`),
    `Check image ${checked} against the photographs, which are the truth about the piece. Answer:`,
    "- samePiece: true when it is the same piece — the same parts, outline and proportions, setting, band, chain or clasp, the same number and placement of stones, the same metal colour — allowing for the different angle. Seen from the side or from behind, a clasp, bail, setting or gallery shows faces no photograph may show, and can look quite different: that alone is not a redesign. False when something has clearly been added, removed, merged, resized or redesigned.",
    drawnFront
      ? '- orientation: "correct" when it shows the piece from the front; "wrong" when it shows another angle.'
      : '- orientation: "correct" when it shows the angle described; "mirrored" when it shows the opposite side instead (the front pointing the other way); "wrong" when it shows some other angle.',
    "- whole: true when the whole piece is visible, uncropped, on a plain white background.",
    '- problems: when samePiece is false or the orientation is not correct, say briefly and specifically what in the drawn frame disagrees with the photographs — for example "5 accent stones on the left shoulder where the photographs show 6" or "the clasp faces the camera where it should be on the far side". Otherwise an empty string.',
  ].join("\n");
}

function KEYFRAME_CHECK_SCHEMA() {
  const { Type } = require("@google/genai");
  return {
    type: Type.OBJECT,
    properties: {
      samePiece: { type: Type.BOOLEAN },
      orientation: { type: Type.STRING, enum: ["correct", "mirrored", "wrong"] },
      whole: { type: Type.BOOLEAN },
      problems: { type: Type.STRING },
    },
    required: ["samePiece", "orientation", "whole", "problems"],
  };
}

/**
 * The check on each filmed quarter: `count` stills of it, in order, read for
 * which way the front points, against the finished front and back frames (the
 * first two images) — so what counts as the front is seen, not guessed. A take that went the long way round shows sides
 * of the piece its quarter never passes (see turnedWrongWay).
 */
function buildFacingPrompt(count) {
  return `Image 1 shows ONE piece of jewellery from its FRONT, image 2 shows the same piece from its BACK. The ${count} images after them are stills, in order, from a video of that piece turning on a turntable. The camera never moves.
For each still, say which way that front points, as seen in the image: "toward the camera" (as in image 1), "left" or "right" (seen from the side, with the front at that edge of the image), "away from the camera" (as in image 2: the front is on the far side and the back, inside or underside of it faces you), or one of the directions in between.
Judge every still on its own by what it shows. The piece may turn either way, or go one way and then back, so do not assume a steady turn.
Answer with "facing": one entry per still, in order, leaving out images 1 and 2.`;
}

function FACING_SCHEMA() {
  const { Type } = require("@google/genai");
  return {
    type: Type.OBJECT,
    properties: { facing: { type: Type.ARRAY, items: { type: Type.STRING, enum: FACINGS } } },
    required: ["facing"],
  };
}

const ASPECT_RATIOS = ["16:9", "9:16"];
const DEFAULT_ASPECT_RATIO = "16:9";
const RESOLUTIONS = ["720p", "1080p"];
const DEFAULT_RESOLUTION = "720p";

module.exports = {
  CAMERA_STYLES,
  SCRIPT_CAMERA,
  SCRIPT_MAX,
  MOOD_STYLES,
  DEFAULT_NEGATIVE_PROMPT,
  buildImageAnimationPrompt,
  buildDesignSpecPrompt,
  DEFAULT_DURATION,
  MIN_DURATION,
  MAX_DURATION,
  MAX_REFERENCE_IMAGES,
  MAX_VIEWS,
  REFERENCE_MODE,
  TURNTABLE,
  buildTurntableSegmentPrompt,
  PHOTO_SHOWS,
  buildPieceReadingPrompt,
  PIECE_READING_SCHEMA,
  buildFrontKeyframePrompt,
  buildDrawnFrontKeyframePrompt,
  buildTurnedKeyframePrompt,
  buildKeyframeCheckPrompt,
  KEYFRAME_CHECK_SCHEMA,
  FACINGS,
  buildFacingPrompt,
  FACING_SCHEMA,
  ASPECT_RATIOS,
  DEFAULT_ASPECT_RATIO,
  RESOLUTIONS,
  DEFAULT_RESOLUTION,
};
