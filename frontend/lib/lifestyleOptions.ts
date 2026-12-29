/**
 * Lifestyle's option lists — who wears the piece, where it goes, how it is
 * framed, and what the scene looks like.
 *
 * Every `value` here is prompt text the backend sends to the model verbatim.
 * That is deliberate: placement and scene are the user's choices, not the
 * model's, and resolving them in the browser is what lets each option say
 * exactly what it will do.
 */

/**
 * The custom model builder's attributes.
 *
 * Several of these are multi-select — the picks are joined into one
 * comma-separated string, which lets the model blend traits and lets
 * Regenerate pick at random from just the outfits chosen rather than the
 * whole wardrobe. Gender and Age stay single-pick.
 */
export const MODEL_ATTRS: { key: string; label: string; options: string[]; note?: string }[] = [
  { key: 'gender', label: 'Gender', options: ['Female', 'Male'] },
  { key: 'body', label: 'Body / Fitness', options: ['Lean, narrow frame', 'Athletic, muscular', 'Softer, rounder frame'] },
  { key: 'skinTone', label: 'Skin Tone', note: 'MST = Monk Skin Tone Scale', options: ['MST 1–2', 'MST 3–4', 'MST 5–6', 'MST 7–8', 'MST 9–10'] },
  { key: 'skinFinish', label: 'Skin Finish', options: ['Soft matte', 'Glowing / dewy', 'Radiant', 'Natural', 'Sun-tanned'] },
  { key: 'hairStyle', label: 'Hair Style', options: ['Long straight', 'Long wavy', 'Curly', 'Short', 'Sleek bun', 'Ponytail'] },
  { key: 'hairColor', label: 'Hair Color', options: ['Black (Level 1)', 'Dark brown (Level 2–3)', 'Medium / light brown (Level 4–5)', 'Dark blonde (Level 6)', 'Blonde (Level 7–8)', 'Light blonde / platinum (Level 9–10)'] },
  // Fallback only — the builder swaps this list for `OUTFITS_MALE` once
  // "Male" is picked (see `outfitsFor`), since a wardrobe of gowns and
  // dresses makes no sense for a male model.
  { key: 'outfit', label: 'Outfit & Styling', options: ['Classic Evening Gown', 'Off-Shoulder Gown', 'One-Shoulder Gown', 'Halter Neck Dress', 'Backless Evening Dress', 'Strapless Dress', 'Plunging V-Neck Dress', 'Boat Neck Blouse', 'Square Neck Top', 'Cowl Neck Dress', 'Silk Wrap Top', 'Turtleneck Sweater', 'Slip Dress', 'Little Black Dress', 'Tailored Blazer', 'Structured Shirt', 'Cape Dress', 'Bodycon Dress', 'Sheath Dress', 'Kaftan', 'Jumpsuit (fitted)', 'Wrap Dress', 'Peplum Top', 'Corset Top'] },
  { key: 'age', label: 'Age', options: ['18–24', '25–34', '35–44', '45–54', '55+'] },
  { key: 'height', label: 'Height', options: ['Petite (under 5\'4")', 'Average (5\'4"–5\'7")', 'Tall (5\'8"–5\'11")', 'Very tall (6\'+)'] },
]

/** `MODEL_ATTRS`'s own "outfit" list — worn when Gender is "Female" or unset. */
const OUTFITS_FEMALE =MODEL_ATTRS.find((attr) => attr.key === 'outfit')!.options

/** Shown instead once "Male" is picked. */
const OUTFITS_MALE = [
  'Tailored Suit',
  'Blazer & Trousers',
  'Dress Shirt (open collar)',
  'Dress Shirt & Tie',
  'Turtleneck Sweater',
  'Henley Shirt',
  'Polo Shirt',
  'Bomber Jacket',
  'Waistcoat & Shirt',
  'Overcoat',
  'Linen Shirt (open collar)',
]

/** Which wardrobe a builder's "outfit" chips should show for the gender picked so far. */
export function outfitsFor(genderPicks: string[] | undefined): string[] {
  return genderPicks?.includes('Male') ? OUTFITS_MALE : OUTFITS_FEMALE
}

export type PlacementOption = { id: string; label: string; value: string };

/**
 * Used when no category is picked. Deliberately names no kind of jewellery:
 * the backend reads the kind out of this text to pick its rules, so a word
 * like "earrings" here would have it prompt for one specific piece.
 */
const AUTO_PLACEMENT: PlacementOption = {
  id: 'auto',
  label: 'From the photo',
  value:
    'Determine from the reference photograph what kind of piece this is, and place it on the one body location where such a piece is actually worn, at the position and length that reads as natural for it. Follow the placement rules below for that kind. Every other part of the model stays bare.',
};

/**
 * Where the piece goes: a category first, then an optional exact spot.
 *
 * Naming the category is what matters most — the backend then sends only
 * that kind's placement and size rules. "From the photo" sends every kind's
 * rules at once, and their size caps got lost among them (studs as big as
 * the earlobe, pendants as wide as a palm). The exact spot is optional:
 * `standard` is where that kind is normally worn, used when none is picked.
 * Every value names its kind ("ring", "earring", "neck", "wrist") because
 * that word is how the backend recognises it.
 */
export const PLACEMENT_GROUPS: { group: string; standard: PlacementOption; items: PlacementOption[] }[] = [
  {
    group: 'Ring',
    standard: { id: 'ring-standard', label: 'Ring', value: 'Place the ring on the left ring finger (fourth finger, between middle and pinky), the standard place a ring is worn, snug at the base of the finger. The ring must appear on this single finger ONLY.' },
    items: [
      { id: 'left-ring', label: 'Left Ring Finger', value: 'Place the ring EXCLUSIVELY on the left ring finger (fourth finger, between middle and pinky). The ring band must encircle the full circumference of the finger at the base, fitting snugly. Size the ring so the band and stone are proportional to this finger\'s diameter. The ring must appear on this single finger ONLY. Do NOT place on any other finger.' },
      { id: 'left-index', label: 'Left Index Finger', value: 'Place the ring EXCLUSIVELY on the left index finger (second finger from thumb). The ring band wraps the base knuckle snugly, proportionally sized to the index finger diameter. The ring must appear on this single finger ONLY.' },
      { id: 'left-middle', label: 'Left Middle Finger', value: 'Place the ring EXCLUSIVELY on the left middle finger (center/longest finger). The ring sits at the base, proportionally sized. The ring must appear on this single finger ONLY. Do NOT place on adjacent fingers.' },
      { id: 'left-pinky', label: 'Left Pinky', value: 'Place the ring EXCLUSIVELY on the left pinky (smallest finger). Scale the ring proportionally smaller to fit the pinky diameter snugly. The ring must appear on this single finger ONLY.' },
      { id: 'left-thumb', label: 'Left Thumb', value: 'Place the ring EXCLUSIVELY on the left thumb. The ring band encircles the base of the thumb, proportionally sized to the wider thumb diameter. The ring must appear on the thumb ONLY.' },
      { id: 'right-ring', label: 'Right Ring Finger', value: 'Place the ring EXCLUSIVELY on the right ring finger (fourth finger). The ring band encircles the base snugly, proportionally sized to this finger\'s diameter. Must appear on this single finger ONLY.' },
      { id: 'right-index', label: 'Right Index Finger', value: 'Place the ring EXCLUSIVELY on the right index finger. The ring wraps the base knuckle proportionally. Must appear on this single finger ONLY.' },
      { id: 'right-middle', label: 'Right Middle Finger', value: 'Place the ring EXCLUSIVELY on the right middle finger. Ring sits at the base, proportionally sized. Must appear on this single finger ONLY.' },
      { id: 'right-pinky', label: 'Right Pinky', value: 'Place the ring EXCLUSIVELY on the right pinky. Scale proportionally smaller for the pinky diameter. Must appear on this single finger ONLY.' },
      { id: 'right-thumb', label: 'Right Thumb', value: 'Place the ring EXCLUSIVELY on the right thumb. Proportionally sized to the wider thumb. Must appear on the thumb ONLY.' },
    ],
  },
  {
    group: 'Earrings',
    standard: { id: 'earrings-standard', label: 'Earrings', value: 'Place the earrings on the earlobes at the piercing point — a pair mirrored on both ears, or one ear only if the reference shows a single earring.' },
    items: [
      { id: 'both-ears', label: 'Both Ears', value: 'Place the earrings as a pair, one on each earlobe at the piercing point, mirrored on both ears.' },
      { id: 'left-ear', label: 'Left Ear', value: 'Place a single earring on the LEFT earlobe at the piercing point. The other ear stays bare or hidden.' },
      { id: 'right-ear', label: 'Right Ear', value: 'Place a single earring on the RIGHT earlobe at the piercing point. The other ear stays bare or hidden.' },
    ],
  },
  {
    group: 'Necklace & Pendant',
    standard: { id: 'neck-standard', label: 'Necklace', value: 'Place the necklace around the neck at the length it is designed for, following the curve of the neck and collarbones; a pendant rests centred near the hollow between the collarbones.' },
    items: [
      { id: 'neck-collarbone', label: 'Pendant at Collarbone', value: 'Place the necklace around the neck, the pendant resting just below the hollow between the collarbones.' },
      { id: 'neck-choker', label: 'Choker', value: 'Place the necklace snugly around the base of the neck as a choker, sitting above the collarbones.' },
      { id: 'neck-long', label: 'Long Drop', value: 'Place the necklace around the neck as a long drop, the pendant resting at the upper chest, a hand-width below the collarbones.' },
    ],
  },
  {
    group: 'Bracelet',
    standard: { id: 'wrist-standard', label: 'Bracelet', value: 'Place the bracelet on the left wrist, the standard wrist for a bracelet, encircling the full wrist, proportionally sized and snug.' },
    items: [
      { id: 'right-wrist', label: 'Right Wrist', value: 'Place the bracelet on the RIGHT wrist, centered between the wrist bone and the base of the palm. The bracelet encircles the full wrist, proportionally sized to appear naturally worn — not floating or loose.' },
      { id: 'left-wrist', label: 'Left Wrist', value: 'Place the bracelet on the LEFT wrist, centered at the wrist. Encircles the full wrist, proportionally sized and snug.' },
    ],
  },
]

/** What gets sent: the exact spot if one is picked, else the category's standard, else "from the photo". */
export function resolvePlacement(category: string | null, spotId: string | null): PlacementOption {
  const group = PLACEMENT_GROUPS.find((entry) => entry.group === category);
  if (!group) return AUTO_PLACEMENT;
  return group.items.find((item) => item.id === spotId) ?? group.standard;
}

/**
 * One kind of piece in a multi-category shot, as sent in `placements`.
 *
 * `value` is the exact spot's text, or "" when none was picked — the backend
 * then picks one of `options` (that kind's spots) at random. `category` is
 * sent by name so the backend never has to guess the kind from the prose,
 * which is how ring runs once got prompted for "earrings".
 */
export type PiecePlacement = { category: string; spot: string | null; value: string; options: string[] };

/**
 * Every picked category, in the picker's own order, with its spot if one was
 * chosen. Used only when two or more categories are picked; a single one
 * still goes through `resolvePlacement`, unchanged.
 */
export function resolvePiecePlacements(categories: string[], spots: Record<string, string | null>): PiecePlacement[] {
  return PLACEMENT_GROUPS.filter((group) => categories.includes(group.group)).map((group) => {
    const picked = group.items.find((item) => item.id === spots[group.group]) ?? null;
    return {
      category: group.group,
      spot: picked?.id ?? null,
      value: picked?.value ?? "",
      options: group.items.map((item) => item.value),
    };
  });
}

/** The short label for a piece's spot, for the run's display prompt. */
export function spotLabel(category: string, spotId: string | null): string | null {
  const group = PLACEMENT_GROUPS.find((entry) => entry.group === category);
  return group?.items.find((item) => item.id === spotId)?.label ?? null;
}

/**
 * Poses. Every one is a tight crop by design — this tool is for jewellery
 * hero shots, not fashion full-lengths.
 *
 * `shot` is the literal framing phrase sent as `shotType`. It replaced a
 * keyword-sniffing heuristic that guessed "full body shot" whenever a pose's
 * own prose happened to contain the word "full" or "body". It is left
 * undefined only on "No specific pose", so the backend can pick its own
 * default — tighter for one piece, roomier for a set.
 */
export const POSES: { id: string; label: string; value: string; shot?: string }[] = [
  { id: 'none', label: 'No specific pose', value: '' },
  { id: 'hand-extended', label: 'Hand Extended', value: 'The model extends her hand forward toward the camera with fingers elegantly spread, placing the jewelry in sharp focus at the center of the frame. The hand fills the foreground.', shot: 'extreme macro close-up' },
  { id: 'hand-rest', label: 'Graceful Hand Rest', value: 'The model rests her hand gracefully on a soft surface or her lap, fingers relaxed and natural. Shallow depth of field with the jewelry as the sharp focal point.', shot: 'extreme macro close-up' },
  { id: 'hand-to-face', label: 'Hand to Face', value: 'The model brings her hand delicately close to her cheek, showcasing the jewelry against a softly blurred face in the background. The jewelry is in sharp focus.', shot: 'extreme macro close-up' },
  { id: 'hand-to-neck', label: 'Hand to Collarbone', value: 'The model\'s fingers rest gently at the base of her neck and collarbone, the jewelry framed intimately against her skin. Her face is softly out of focus above the frame.', shot: 'extreme macro close-up' },
  { id: 'candid-cup', label: 'Candid with Cup', value: 'The model holds a warm cup or mug in both hands near her chest, in a quiet, candid, unposed moment. The jewelry catches the light naturally on her hand.', shot: 'extreme macro close-up' },
  { id: 'chin-rest', label: 'Chin Rest Close-Up', value: 'The model\'s fingers rest delicately against her chin or cheek, lips and jawline softly visible just behind. The jewelry on her hand is the sharp focal point in the foreground.', shot: 'extreme macro close-up' },
  { id: 'ear-jaw-macro', label: 'Ear & Jaw Macro', value: 'An extreme macro crop on the ear, jawline, and neck, hair swept back to reveal the piece clearly — photographed with the intimacy of a beauty campaign close-up.', shot: 'extreme macro close-up' },
  { id: 'necklace-macro', label: 'Necklace at Collarbone', value: 'A tight macro crop centered on the collarbone and base of the neck, the pendant or necklace resting naturally against the skin. The face is mostly out of frame.', shot: 'extreme macro close-up' },
  { id: 'dewy-skin', label: 'Dewy Skin Glow', value: 'A macro crop on fresh, dewy, glowing skin at the neck or collarbone, with the neckline of her outfit still in frame — soft light catching both the skin and the jewelry for a luminous, spa-like glow.', shot: 'extreme macro close-up' },
  { id: 'floral-macro', label: 'With Floral Accent', value: 'A close macro crop with the jewelry-adorned hand or neck framed alongside a few soft, out-of-focus flower petals — a romantic, delicate editorial mood.', shot: 'extreme macro close-up' },
  { id: 'wrist-raise', label: 'Wrist Raised', value: 'The model raises her wrist elegantly toward the camera in a poised, editorial manner, in close macro crop. The jewelry is front and center.', shot: 'extreme macro close-up' },
  { id: 'front-portrait', label: 'Front Portrait', value: 'A close portrait crop facing the camera, even lighting, jewelry prominently visible against softly blurred features.', shot: 'close-up portrait' },
  { id: 'side-profile', label: 'Side Profile', value: 'A close side-profile crop, ideal for ear, neck, or hair accessories — the jewelry catches the light beautifully.', shot: 'close-up portrait' },
  { id: 'looking-down', label: 'Looking Down', value: 'The model tilts her head slightly downward, camera framing the jewelry from above in an intimate, close editorial crop.', shot: 'close-up portrait' },
]

/**
 * Scene and background themes, sent verbatim as `sceneInstruction`.
 *
 * Each names a real place, one light with a direction, and what is behind her:
 * a mood or a "backdrop" alone came back as a curtain or a blurred wall, which
 * is what made shots look AI-made. The camera and film look are the backend's
 * (prompts/lifestyle.js, SCENE_NOTE). "Surprise Me" carries no value of its
 * own; `resolveScene` picks a real one at generate time.
 */
export const THEMES: { id: string; label: string; value: string }[] = [
  { id: 'random', label: 'Surprise Me', value: '' },
  { id: 'cinematic-room', label: 'Cinematic Room', value: 'An old, elegant sitting room in the late afternoon: worn wood, a heavy curtain half drawn, a lamp not yet lit. One tall window to the side is the only light, warm on her and gone by the far wall.' },
  { id: 'city-night', label: 'City at Night', value: 'A city street just after dark, seen from a café doorway. Warm light from the café falls on one side of her; behind her are parked cars, a wet road and shop windows at different distances.' },
  { id: 'rainy-window', label: 'Rainy Window', value: 'Beside a tall window on a grey, rainy day. Cool, soft daylight comes through the wet glass from one side only, and the room behind her is dim, with one small warm lamp far back.' },
  { id: 'golden-hour', label: 'Golden Hour', value: 'A stone terrace or a quiet street in the last hour of sun. Low, warm sunlight comes from behind and to one side, catching the edge of her hair and shoulder, with an old wall and trees some way behind her.' },
  { id: 'cozy-home', label: 'Cozy Home', value: 'A real kitchen or reading corner in the morning. Daylight from a window to one side, a used mug, an open book and a chair pushed back behind her.' },
  { id: 'dewy-glow', label: 'Dewy Glow', value: 'A bright bathroom or bedroom early in the morning, white tiles or linen, a slightly open window. Clear, cool daylight from the side on fresh, clean skin with its real texture.' },
  { id: 'floral-editorial', label: 'Floral Editorial', value: 'A flower shop or a garden room before opening. Magnolia branches and white flowers stand in buckets and old vases at different heights behind her, some past their best; overcast daylight comes from the open door on one side.' },
  { id: 'silk-drape', label: 'Silk & Linen', value: 'A bedroom or dressing room with an unmade linen bed and a silk robe over a chair, creased from use. Low side light from a window skims across the fabric.' },
  { id: 'dark-luxury', label: 'Dark Luxury', value: 'A dim hotel bar or private library in the evening: dark wood, leather, brass, bottles or books on shelves behind her. One warm lamp close to her on one side, the rest of the room in deep brown shadow that still shows detail.' },
  { id: 'studio-clean', label: 'Clean Studio', value: 'A photographer\'s daylight studio with a plain, warm grey paper backdrop two metres behind her, its tone uneven where the light falls off. One large window to the side is the only light, with a soft shadow on the far side of her face and neck.' },
]

/**
 * Resolves "Surprise Me" to one real theme before the request is sent, so
 * the backend always receives a concrete scene — the model is never left to
 * pick for itself.
 */
export function resolveScene(themeId: string): { label: string; value: string } {
  if (themeId !== "random") {
    const theme = THEMES.find((entry) => entry.id === themeId);
    if (theme) return theme;
  }
  const pool = THEMES.filter((entry) => entry.id !== "random");
  return pool[Math.floor(Math.random() * pool.length)];
}

/** Quick changes, first in the chat's list of ideas. */
export const HINTS = [
  'Change background to outdoor garden',
  'Make lighting warmer, golden hour feel',
  'Zoom in closer on the jewelry',
  'Try a more editorial mood',
  'Soften the background blur',
]
