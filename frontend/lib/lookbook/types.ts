/**
 * A Live Lookbook page, as the builder edits it and the public page renders
 * it. One JSON document: the page's theme, its cards in order, and the words
 * a link preview shows.
 *
 * The backend stores it as it is sent (backend/src/services/lookbookDesign.js
 * checks sizes, pictures, colours and links, not each field), so the shapes
 * here are the contract. A field added later must have a default in
 * `lib/lookbook/defaults.ts`, which is what opens an older page safely.
 *
 * Naming rules the backend relies on: a colour field ends in `Color` and is
 * a hex value; a picture's stored addresses are `url`, `thumbnailUrl` and
 * `posterUrl`.
 */

export const LOOKBOOK_VERSION = 1 as const;

/* ── Pictures and clips ──────────────────────────────────────────────── */

export type MediaKind = "image" | "video";

/** One stored picture or clip. Always one of Sparkle's own R2 urls. */
export type Media = {
  kind: MediaKind;
  /** The full original: what zoom shows, and what a large slot loads. */
  url: string;
  /** The 640px copy: what the builder and small slots show. Images only. */
  thumbnailUrl?: string | null;
  /** A still for a clip, shown until it plays. */
  posterUrl?: string | null;
  width?: number | null;
  height?: number | null;
  /**
   * The picture may be see-through (a cutout). Its thumbnail was flattened
   * onto white when it was made, so such a picture is always shown from its
   * original, or a dark page would get white boxes.
   */
  alpha?: boolean;
  alt?: string;
  /** Published pages only, added by the backend (services/lookbookPhotos.js): a copy up to 2048px, its width, and a tiny blur to show until it lands. */
  webUrl?: string;
  webWidth?: number;
  blur?: string | null;
};

/* ── The page's look ─────────────────────────────────────────────────── */

export type FontId =
  | "playfair"
  | "cormorant"
  | "bodoni"
  | "dm-serif"
  | "cinzel"
  | "marcellus"
  | "italiana"
  | "great-vibes"
  | "pinyon"
  | "inter"
  | "montserrat"
  | "josefin"
  | "jost"
  | "bebas";

export type LogoPlacement = "left" | "center" | "right" | "hidden";
export type PageBackground = "solid" | "glow" | "gradient";

export const PRELOADER_STYLES = ["classic", "counter", "iris", "sweep", "curtain", "shutter", "cascade", "wave"] as const;

/** The page's opening: it starts under one colour, which moves off the way its style says (components/lookbook/Preloader.tsx). */
export type Preloader = {
  enabled: boolean;
  style: (typeof PRELOADER_STYLES)[number];
  color: string;
  /** How many columns it is cut into: classic and cascade. */
  steps: number;
  speed: "calm" | "normal" | "quick";
  /** The side that moves first (classic), or that the page appears from (sweep). */
  from: "left" | "right";
  /** Classic, cascade and wave. */
  leaves: "up" | "down";
  /** Seconds it covers the page, longer only for a slow first photo. */
  hold: number;
  showText: boolean;
  /** Whatever the person writes, line breaks kept. Empty: the brand's name, or a line of our own. */
  text: string;
  /** Per cent of its usual size. */
  textSize: number;
  /** Null: the page's own big-title font. */
  textFont: FontId | null;
  textPlace: "top" | "middle" | "bottom";
  /** Null: black or white, whichever reads on the colour. */
  wordsColor: string | null;
  showLogo: boolean;
  /** Only on a visitor's first visit. */
  onceOnly: boolean;
};

export type LookbookTheme = {
  /** Which starting design the page came from ("blank" for now). Kept for a future library of ready-made designs. */
  templateId: string;

  bgColor: string;
  surfaceColor: string;
  textColor: string;
  headingColor: string;
  mutedColor: string;
  accentColor: string;
  /** Words on an accent-coloured button. */
  accentTextColor: string;
  /** How the page background is drawn: flat, a soft glow at the top, or a gentle gradient. */
  background: PageBackground;

  /** The hero's big title. */
  displayFont: FontId;
  /** Every other card's title. */
  headingFont: FontId;
  bodyFont: FontId;
  headingUppercase: boolean;
  /** Letter spacing for titles, in em. */
  headingTracking: number;
  headingWeight: number;
  /** Body text size, in px, before a card's own text size. */
  baseSize: number;

  /** Default corner radius for cards and pictures, in px. A card can set its own. */
  radius: number;
  /** Space between cards, in px. */
  gap: number;
  /** How wide content gets on a large screen, in px. */
  maxWidth: number;

  logo: Media | null;
  /** Logo height, in px. */
  logoSize: number;
  logoPlacement: LogoPlacement;
  /** Shown in the header beside the logo, or alone when there is none. */
  brandName: string;

  preloader: Preloader;
};

/* ── Cards ───────────────────────────────────────────────────────────── */

export type CardType =
  | "hero"
  | "gallery"
  | "spotlight"
  | "before_after"
  | "showcase"
  | "stories"
  | "stack"
  | "infinite"
  | "orbit"
  | "passage"
  | "reel"
  | "video"
  | "story"
  | "specs"
  | "contact"
  | "spacer";

export type Align = "left" | "center" | "right";
/** Edge to edge, the page's content width, or a narrow reading column. */
export type CardWidth = "full" | "wide" | "narrow" | "custom";
/** "whole" shows every pixel of the picture; "fill" covers the frame and may trim edges. */
export type Fit = "whole" | "fill";
export type PresetAspect = "auto" | "1:1" | "4:5" | "3:4" | "2:3" | "3:2" | "16:9" | "9:16";
/** A preset, or a shape of the person's own written "custom:width:height", e.g. "custom:7:5" (see `aspectRatio`). */
export type Aspect = PresetAspect | `custom:${number}:${number}`;
export type CardBackground = "none" | "surface" | "accent" | "custom";

export type CardStyle = {
  /** The card's layout — each card type has its own list (see VARIANTS). */
  variant: string;
  align: Align;
  width: CardWidth;
  /** How wide the card is, in px, when `width` is "custom". */
  customWidth: number;
  /** px, or vw: a share of the page's own width (so the builder's phone preview answers to it too). */
  customWidthUnit: "px" | "vw";
  /** Padding inside the card, in px. */
  paddingY: number;
  paddingX: number;
  /** Extra space above the card, on top of the page's gap. */
  spaceAbove: number;
  /** Corner radius in px; null follows the page's. */
  radius: number | null;
  background: CardBackground;
  bgColor: string | null;
  textColor: string | null;
  headingColor: string | null;
  /** Multiplies every text size on the card. */
  textScale: number;
  fit: Fit;
  aspect: Aspect;
  /** A tint laid over pictures under text, 0–0.9. */
  overlay: number;
  overlayColor: string | null;
};

export type AnimationType = "none" | "fade" | "slide" | "zoom" | "parallax";
export type SlideDirection = "up" | "down" | "left" | "right";

export type CardAnimation = {
  type: AnimationType;
  direction: SlideDirection;
  /** Seconds the entrance takes — the "speed". */
  duration: number;
  /** Seconds before it starts. */
  delay: number;
  /** Parallax only: how far the picture drifts, 0–1. */
  strength: number;
};

type CardBase<T extends CardType> = {
  id: string;
  type: T;
  /** Kept in the builder, left off the public page. */
  hidden?: boolean;
  style: CardStyle;
  animation: CardAnimation;
};

export type HeroHeight = "screen" | "tall" | "medium" | "auto" | "custom";
export type HeroButtonTarget = "next" | "contact" | "none";

export type HeroCard = CardBase<"hero"> & {
  media: Media | null;
  eyebrow: string;
  title: string;
  subtitle: string;
  height: HeroHeight;
  /** The hero's height in px, when `height` is "custom". */
  customHeight: number;
  /** px, or vh: a share of one screen. */
  customHeightUnit: "px" | "vh";
  buttonLabel: string;
  buttonTarget: HeroButtonTarget;
};

export type GalleryItem = { id: string; media: Media | null; caption: string };

export type GalleryCard = CardBase<"gallery"> & {
  eyebrow: string;
  title: string;
  caption: string;
  items: GalleryItem[];
  /** Columns on a large screen. */
  columns: number;
  /** Columns on a phone. */
  mobileColumns: number;
  showCaptions: boolean;
};

export type SpotlightDetail = { id: string; label: string; value: string };

export type SpotlightCard = CardBase<"spotlight"> & {
  media: Media | null;
  eyebrow: string;
  title: string;
  description: string;
  details: SpotlightDetail[];
  price: string;
  showPrice: boolean;
};

export type ShowcaseItem = { id: string; media: Media | null; title: string; subtitle: string };

/** A big picture beside a curved wheel of names: scrolling or tapping a name brings its picture up. */
export type ShowcaseCard = CardBase<"showcase"> & {
  items: ShowcaseItem[];
  /** Whether the card opens with a small heading and title above the picture. Off unless asked for. */
  showHeading: boolean;
  eyebrow: string;
  title: string;
};

/** One story: a photo or a clip, and an optional line over its foot. */
export type StoriesItem = { id: string; media: Media | null; caption: string };

export type StoriesFrameSize = "s" | "m" | "l";

/**
 * Stories, the way Instagram shows them: one tall frame at a time with a bar
 * per story along its top that fills as it plays, the brand's name and logo
 * beneath, and a tap on the left or right side to go back or on. A photo
 * stays up for `seconds`; a clip plays to its end.
 */
export type StoriesCard = CardBase<"stories"> & {
  items: StoriesItem[];
  /** The name in the story's header. Empty shows the page's brand name. */
  name: string;
  /** The small words beside the name — Instagram's "2h": "New", "Bridal", a date. */
  label: string;
  /** How long a photo stays up, in seconds. A clip plays to its end. */
  seconds: number;
  /** After the last story, start again from the first; otherwise stop on the last. */
  loop: boolean;
  /** The round back and next buttons at the frame's sides. Tapping the left or right of a story works either way. */
  showArrows: boolean;
  /** How big the frame is on a large screen; a phone always fits it to the screen. */
  size: StoriesFrameSize;
  /** Whether the card opens with a small heading and title above the frame. Off unless asked for. */
  showHeading: boolean;
  eyebrow: string;
  title: string;
};

/** One card of a Stack: a photo and an optional line shown under the stack while it is in front. */
export type StackItem = { id: string; media: Media | null; caption: string };

/**
 * A stack of photo cards fanned out behind one another. A tap sends the front card to the back and
 * brings the next one forward, round and round.
 */
export type StackCard = CardBase<"stack"> & {
  items: StackItem[];
  /** "03 / 08" under the stack. */
  showCount: boolean;
  /** Turns by itself every `seconds`, as well as on a tap. */
  autoplay: boolean;
  seconds: number;
  /** How big the stack is on a large screen; a phone fits it to the screen. */
  size: StoriesFrameSize;
  /** Whether the card opens with a small heading and title above the stack. Off unless asked for. */
  showHeading: boolean;
  eyebrow: string;
  title: string;
};

/** How fast an Infinite gallery drifts on by itself when no one is moving through it; "off" for never. */
export type DriftSpeed = "off" | "slow" | "medium" | "fast";
/** How full an Infinite gallery's world is. A handful of photos repeat to fill it. */
export type DriftAmount = "few" | "some" | "many";

/**
 * An endless 3D world of photos, the near ones large and the far ones small, fading into the page.
 * The wheel (or a pinch) moves ahead and back, a drag (either mouse button) looks left, right, up
 * and down, and a click flies up to a photo; a second click opens it full screen. Photos are
 * scattered ("cloud") or lined up in walls ("grid"), and repeat to fill the world.
 */
export type InfiniteCard = CardBase<"infinite"> & {
  items: GalleryItem[];
  speed: DriftSpeed;
  amount: DriftAmount;
  /** Fine control of how full the world is, in percent of the chosen amount: 100 is as chosen. */
  density: number;
  /** How large the photos are, in percent: 100 is as designed. */
  photoSize: number;
  /** How far into the distance photos show before they melt into the page, in percent: 100 is as designed. */
  depth: number;
  /** How tall the field is, as a share of the screen: never all of it, so the page scrolls past. */
  height: StoriesFrameSize;
  /** Whether the card opens with a small heading and title above the field. Off unless asked for. */
  showHeading: boolean;
  eyebrow: string;
  title: string;
};

/** How fast an Orbit's ring of cards turns; "off" holds it still. */
export type TurnSpeed = DriftSpeed;

/** The most cards an Orbit holds: more crowd the ring and spoil the design. Extra photos aren't shown. */
export const ORBIT_MAX_CARDS = 8;

/**
 * Photo cards that start as one neat pile and open out into a ring, which then turns slowly round
 * and round. A tap on a card brings it to the middle, large, with the rest of the ring blurred
 * behind it; a tap anywhere else puts it back. Each card can carry its number ("007").
 */
export type OrbitCard = CardBase<"orbit"> & {
  items: GalleryItem[];
  speed: TurnSpeed;
  /** How large the cards are on a computer; a phone fits the ring to the screen. */
  size: StoriesFrameSize;
  /** "001", "002"… in each card's corner. */
  showNumbers: boolean;
  /** Whether the card opens with a small heading and title above the ring. Off unless asked for. */
  showHeading: boolean;
  eyebrow: string;
  title: string;
};

/**
 * A passage of photos: a corridor (or a round tube) whose walls, floor and ceiling are hung with
 * photos, which the page glides slowly through, on and on. The wheel (or a drag) moves ahead or
 * back. A tap on a photo lifts it off the wall and brings it to the front, flat and large, with its
 * name under it and its place ("07 / 08"); a tap anywhere else puts it back on the wall.
 */
export type PassageCard = CardBase<"passage"> & {
  /** Each photo, with its name: shown under it when it is brought to the front. */
  items: GalleryItem[];
  /** How fast the passage glides on by itself; "off" holds it still until someone scrolls. */
  speed: DriftSpeed;
  /** How closely the photos hang. A few photos repeat along the passage. */
  amount: DriftAmount;
  /** How tall the passage is, as a share of the screen: never all of it, so the page scrolls past. */
  height: StoriesFrameSize;
  /** Panels of colour hung among the photos, as on a gallery's painted walls. */
  showTiles: boolean;
  tileColor: string;
  /** Whether the card opens with a small heading and title above the passage. Off unless asked for. */
  showHeading: boolean;
  eyebrow: string;
  title: string;
};

/**
 * A dock of photo slices: tall, narrow strips side by side that swell open into the whole picture as
 * the pointer comes near, the neighbours giving way in a smooth falloff, as icons do in a dock. On a
 * touch screen a tap swells a slice and a drag along the row moves the swell; a second tap opens the
 * photo full screen. Each photo can carry a name, shown under the swollen slice.
 */
export type ReelCard = CardBase<"reel"> & {
  items: GalleryItem[];
  /** How tall the dock is, as a share of the screen. */
  height: StoriesFrameSize;
  /** How far the swell reaches: a few slices around the pointer, or most of the row, in percent (100 is as designed). */
  swell: number;
  /** The photo's name under the swollen slice, and its place ("03 / 08"). */
  showCaptions: boolean;
  /** Whether the card opens with a small heading and title above the dock. Off unless asked for. */
  showHeading: boolean;
  eyebrow: string;
  title: string;
};

export type BeforeAfterCard = CardBase<"before_after"> & {
  before: Media | null;
  after: Media | null;
  beforeLabel: string;
  afterLabel: string;
  title: string;
  caption: string;
  /** Where the divider starts, 0–100. */
  start: number;
};

export type VideoCard = CardBase<"video"> & {
  media: Media | null;
  title: string;
  caption: string;
  autoplay: boolean;
  loop: boolean;
  showControls: boolean;
};

export type StoryCard = CardBase<"story"> & {
  eyebrow: string;
  title: string;
  body: string;
  signature: string;
};

export type SpecRow = { id: string; name: string; detail: string; price: string };

export type SpecsCard = CardBase<"specs"> & {
  title: string;
  caption: string;
  nameLabel: string;
  detailLabel: string;
  priceLabel: string;
  rows: SpecRow[];
  showPrices: boolean;
  note: string;
};

export type ContactKind = "whatsapp" | "email" | "phone" | "link";

export type ContactButton = {
  id: string;
  kind: ContactKind;
  label: string;
  /** A phone number, an email address or a web address, by kind. */
  value: string;
  /** WhatsApp and email: the message the client's app opens with. */
  message: string;
};

export type ContactCard = CardBase<"contact"> & {
  eyebrow: string;
  title: string;
  body: string;
  buttons: ContactButton[];
  /** Also keep the first button floating at the bottom of the screen. */
  floating: boolean;
};

export type SpacerCard = CardBase<"spacer"> & {
  /** Height of the space, in px. */
  height: number;
};

export type LookbookCard =
  | HeroCard
  | GalleryCard
  | SpotlightCard
  | BeforeAfterCard
  | ShowcaseCard
  | StoriesCard
  | StackCard
  | InfiniteCard
  | OrbitCard
  | PassageCard
  | ReelCard
  | VideoCard
  | StoryCard
  | SpecsCard
  | ContactCard
  | SpacerCard;

export type CardOf<T extends CardType> = Extract<LookbookCard, { type: T }>;

/** What a link preview (WhatsApp, iMessage) and the browser tab say. Empty falls back to the lookbook's name. */
export type LookbookMeta = { title: string; description: string };

export type LookbookDesign = {
  version: typeof LOOKBOOK_VERSION;
  theme: LookbookTheme;
  cards: LookbookCard[];
  meta: LookbookMeta;
};

/* ── What each card type offers ──────────────────────────────────────── */

export const CARD_LABELS: Record<CardType, string> = {
  hero: "Hero",
  gallery: "Gallery",
  spotlight: "Spotlight",
  before_after: "Before / after",
  showcase: "Showcase",
  stories: "Stories",
  stack: "Stack",
  infinite: "Infinite gallery",
  orbit: "Orbit",
  passage: "Passage gallery",
  reel: "Elastic reel",
  video: "Turntable / video",
  story: "Story",
  specs: "Specs & prices",
  contact: "Contact",
  spacer: "Spacer / divider",
};

export const CARD_HINTS: Record<CardType, string> = {
  hero: "A big picture or clip with the collection's name",
  gallery: "A grid or carousel; tap any photo to zoom",
  spotlight: "One piece, large, with its details",
  before_after: "Tap a name on a curved list to change the picture",
  showcase: "A big picture beside a curved list of names",
  stories: "Tap-through stories with progress bars, like Instagram",
  stack: "A stack of photo cards; a tap sends the front one to the back",
  infinite: "A 3D world of photos: scroll to move through it, click one to fly to it",
  orbit: "A pile of photo cards that opens into a turning ring; tap one to bring it forward",
  passage: "A tunnel of photos you glide through; tap one to lift it off the wall",
  reel: "A dock of photo slices that swell open into full images as you move along them",
  video: "An Image to Video turntable, or any clip",
  story: "A paragraph, a quote or two columns of text",
  specs: "A table of pieces, with prices shown or hidden",
  contact: "WhatsApp, email and phone buttons",
  spacer: "Breathing room, a line or an ornament",
};

/** Layout variants per card type, in the order the inspector offers them. */
export const VARIANTS: { [T in CardType]: { id: string; label: string }[] } = {
  hero: [
    { id: "overlay", label: "Overlay" },
    { id: "split", label: "Split" },
    { id: "stacked", label: "Stacked" },
    { id: "framed", label: "Framed" },
  ],
  gallery: [
    { id: "grid", label: "Grid" },
    { id: "masonry", label: "Masonry" },
    { id: "carousel", label: "Carousel" },
    { id: "editorial", label: "Editorial" },
  ],
  spotlight: [
    { id: "image-left", label: "Left" },
    { id: "image-right", label: "Right" },
    { id: "image-top", label: "Top" },
    { id: "centered", label: "Centre" },
  ],
  showcase: [
    { id: "arc", label: "Arc" },
    { id: "list", label: "Straight" },
  ],
  stories: [
    { id: "story", label: "Story" },
    { id: "phone", label: "Phone" },
  ],
  stack: [
    { id: "offset", label: "Offset" },
    { id: "pile", label: "Pile" },
  ],
  infinite: [
    { id: "cloud", label: "Cloud" },
    { id: "grid", label: "Grid" },
  ],
  orbit: [
    { id: "ring", label: "Ring" },
    { id: "wheel", label: "Wheel" },
  ],
  passage: [
    { id: "corridor", label: "Corridor" },
    { id: "tube", label: "Tube" },
  ],
  reel: [
    { id: "dock", label: "Dock" },
    { id: "fan", label: "Fan" },
  ],
  before_after: [
    { id: "slider", label: "Slider" },
    { id: "side-by-side", label: "Side" },
  ],
  video: [
    { id: "full", label: "Full" },
    { id: "framed", label: "Framed" },
    { id: "phone", label: "Phone" },
  ],
  story: [
    { id: "classic", label: "Classic" },
    { id: "quote", label: "Quote" },
    { id: "columns", label: "2 cols" },
    { id: "dropcap", label: "Cap" },
  ],
  specs: [
    { id: "table", label: "Table" },
    { id: "list", label: "List" },
    { id: "cards", label: "Cards" },
  ],
  contact: [
    { id: "stacked", label: "Stacked" },
    { id: "inline", label: "Row" },
    { id: "panel", label: "Panel" },
  ],
  spacer: [
    { id: "space", label: "Space" },
    { id: "line", label: "Line" },
    { id: "ornament", label: "Mark" },
    { id: "dots", label: "Dots" },
  ],
};

/** The card types that hold pictures, and so have fit, aspect and overlay settings. */
export const MEDIA_CARDS: CardType[] = ["hero", "gallery", "spotlight", "before_after", "showcase", "stories", "stack", "infinite", "orbit", "passage", "reel", "video"];
