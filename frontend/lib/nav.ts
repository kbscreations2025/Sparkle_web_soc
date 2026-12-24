"use client";

import { useMemo } from "react";
import { Wand2, Film, Type, PenTool, PenLine, Image as ImageIcon, ScanText, Newspaper, MessageSquare, Leaf, History, BookOpenText, DraftingCompass, type LucideIcon } from "lucide-react";
import { useAuth } from "./auth-context";
import { can } from "./permissions";
import { LOOKBOOK_PERMISSION } from "./lookbook/access";
import { NEW_CLEANING_MODELS, TESTING_CLEANING_MODELS } from "./api";

/** New Cleaning/High-Res Image Generation's model labels — what a run recorded when it was made on that page's GPT models rather than Default's Gemini ones. */
const NEW_CLEANING_MODEL_LABELS = new Set<string>(NEW_CLEANING_MODELS.map((m) => m.label));
/** Cleaning in Testing's model labels — none of them is offered on another cleaning page. */
const TESTING_CLEANING_MODEL_LABELS = new Set<string>(TESTING_CLEANING_MODELS.map((m) => m.label));

export type NavItem = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** An item without an `href` has no page yet — give it one to make it navigable. */
  href?: string;
  /** Hidden unless the user's grants match. Omitted means visible to everyone. A list means any one of them. */
  permission?: string | readonly string[];
};

/** A tool as the dashboard grid shows it: the nav item plus its card artwork. */
export type Tool = NavItem & {
  description: string;
  image?: string;
  /**
   * The tool's name where there is room for only a word — History's tile
   * badges, over a picture a hundred pixels wide. The usual initialism for an
   * "X to Y" tool ("T2I"), a short word for the rest; the badge keeps the
   * tool's colour and the full name on hover, so it is never a guess.
   */
  shortLabel: string;
  /**
   * False for a tool that makes no History entries (Live Lookbook builds
   * pages, not results), so History doesn't offer a filter that finds nothing.
   */
  inHistory?: boolean;
};

/**
 * The tools both surfaces show — the dashboard grid and the nav rail — defined
 * once so a card and its nav pill can never disagree about a tool's name, icon
 * or permission. They drifted while these were two separate lists.
 *
 * `permission` uses the same grammar as a member's `permissions` array in
 * Mongo, so `tool.*.run` reveals every tool while `tool.cleaning.run` reveals
 * only that one. The ids are the tool keys the backend validates against in
 * `backend/src/grants.js` — keep the two spellings in step.
 */
export const TOOLS: Tool[] = [
  {
    id: "cleaning",
    label: "Image Cleaning",
    shortLabel: "Clean",
    icon: Wand2,
    description: "Remove distractions, studio-grade results",
    image: "/dashboard/cleaning.webp",
    href: "/cleaning",
    permission: "tool.cleaning.run",
  },
  {
    id: "life_style",
    label: "Lifestyle",
    shortLabel: "Life",
    icon: Leaf,
    description: "Consistent character across all renders",
    image: "/dashboard/lyfestyle.webp",
    href: "/life-style",
    permission: "tool.life_style.run",
  },
  {
    id: "image_to_video",
    label: "Image to Video",
    shortLabel: "I2V",
    icon: Film,
    description: "Animate stills into cinematic loops",
    image: "/dashboard/video.webp",
    href: "/image-to-video",
    permission: "tool.image_to_video.run",
  },
  {
    id: "text_to_image",
    label: "Text to Image",
    shortLabel: "T2I",
    icon: Type,
    description: "Describe it, AI renders it",
    image: "/dashboard/image.webp",
    href: "/text-to-image",
    permission: "tool.text_to_image.run",
  },
  {
    id: "text_to_sketch",
    label: "Text to Sketch",
    shortLabel: "T2S",
    icon: PenTool,
    description: "Describe it, AI sketches it",
    image: "/dashboard/sketch2.webp",
    href: "/text-to-sketch",
    permission: "tool.text_to_sketch.run",
  },
  {
    id: "sketch_to_image",
    label: "Sketch to Image",
    shortLabel: "S2I",
    icon: ImageIcon,
    description: "Upload a sketch, AI renders it",
    image: "/dashboard/image2.webp",
    href: "/sketch-to-image",
    permission: "tool.sketch_to_image.run",
  },
  {
    id: "image_to_text",
    label: "Image to Text",
    shortLabel: "I2T",
    icon: ScanText,
    description: "Upload an image, AI describes it",
    image: "/dashboard/image3.webp",
    href: "/image-to-text",
    permission: "tool.image_to_text.run",
  },
  {
    id: "image_to_sketch",
    label: "Image to Sketch",
    shortLabel: "I2S",
    icon: PenLine,
    description: "Upload an image, AI sketches it",
    image: "/dashboard/sketch.webp",
    href: "/image-to-sketch",
    permission: "tool.image_to_sketch.run",
  },
  {
    id: "marketing_kit",
    label: "Marketing Kit",
    shortLabel: "Kit",
    icon: Newspaper,
    description: "PDF + images, descriptions, specs & captions",
    image: "/dashboard/marketkit.webp",
    href: "/marketing-kit",
    permission: "tool.marketing_kit.run",
  },
  {
    id: "chat_to_edit",
    label: "Chat to Edit",
    shortLabel: "Edit",
    icon: MessageSquare,
    description: "Iteratively refine a jewellery image, one message at a time",
    image: "/dashboard/chatToEdit.webp",
    href: "/chat-to-edit",
    permission: "tool.chat_to_edit.run",
  },
  {
    id: "live_lookbook",
    label: "Live Lookbook",
    shortLabel: "Look",
    icon: BookOpenText,
    description: "Build an interactive page for your collection and share it as a link",
    image: "/dashboard/live-lookbook.svg",
    href: "/live-lookbook",
    // Its own grant, or Marketing Kit's: the backend accepts either (routes/lookbooks.js).
    permission: LOOKBOOK_PERMISSION,
    inHistory: false,
  },
  {
    id: "cad_to_render",
    label: "Corel / CAD to Render",
    shortLabel: "CAD",
    icon: DraftingCompass,
    description: "Upload the drawing, get it rendered in the views you pick",
    image: "/dashboard/cad-to-render.svg",
    href: "/cad-to-render",
    permission: "tool.cad_to_render.run",
    // Nothing runs there yet. Goes once it does, with the key added to backend/src/generations.js.
    inHistory: false,
  },
];

/** The nav rail: every tool, plus History — which is a page, not a tool, so it has no card. */
export const NAV: NavItem[] = [
  ...TOOLS,
  { id: "history", label: "History", icon: History, href: "/history", permission: "result.read.own" },
  // Only for whoever in the organization holds the audit grant — most
  // members will never see this entry.
  // { id: "audit_log", label: "Audit Log", icon: ScrollText, href: "/audit-log", permission: "org.audit.read" },
];

/**
 * The nav entries this person is allowed to see.
 *
 * Shared by the sidebar and the phone drawer so the two can never disagree
 * about what is on offer — they render differently, but "which items" is one
 * rule, and it lives here beside the list it filters.
 *
 * Memoised: it only changes when the user does, and both callers re-render
 * for unrelated reasons (a hover, a route change) that must not re-filter.
 */
export function useNavItems() {
  const { user } = useAuth();
  return useMemo(() => NAV.filter((item) => can(user, item.permission)), [user]);
}

/**
 * Image Cleaning's cards with pages of their own. Their runs are recorded as
 * `tool: "cleaning"` with a `mode`, and History lists each as a tool of its
 * own — its own filter and badge — rather than burying them under Image
 * Cleaning, which there means plain cleaning only. The ids are what History
 * filters by; mirrors CLEANING_SUBTOOLS in backend/src/generations.js.
 */
export const CLEANING_SUBTOOLS = [
  { id: "shank_retouch", label: "Shank Retouch", shortLabel: "Shank", mode: "shank" },
  { id: "views_generator", label: "Views Generator", shortLabel: "Views", mode: "product_views" },
  { id: "jewellery_swap", label: "Jewellery Swap", shortLabel: "Swap", mode: "replacement" },
] as const;

/**
 * The name History files a run under: the card a cleaning run was made on,
 * where it was one of those above, otherwise the run's tool. Every badge,
 * label and filter in History goes through this, so a run is called the same
 * thing everywhere it appears.
 */
export function historyToolOf(item: { tool: string; mode?: string | null }): string {
  if (item.tool !== "cleaning" || !item.mode) return item.tool;
  return CLEANING_SUBTOOLS.find((card) => card.mode === item.mode)?.id ?? item.tool;
}

/** Tools whose page is gone. Their past runs keep a name in History, and open where that work is done now (TOOL_WORKSPACE_PATHS). */
const RETIRED_TOOLS = [{ id: "product_background", label: "Product Background", shortLabel: "BG" }];

/** Tool key → display name, for anywhere that has an id and needs to name it. */
export const TOOL_LABELS: Record<string, string> = Object.fromEntries([
  ...[...TOOLS, ...RETIRED_TOOLS].map((tool) => [tool.id, tool.label]),
  ...CLEANING_SUBTOOLS.map((card) => [card.id, card.label]),
]);

/** Tool key → the one-word name for a badge with no room — see `Tool.shortLabel`. */
export const TOOL_SHORT_LABELS: Record<string, string> = Object.fromEntries([
  ...[...TOOLS, ...RETIRED_TOOLS].map((tool) => [tool.id, tool.shortLabel]),
  ...CLEANING_SUBTOOLS.map((card) => [card.id, card.shortLabel]),
]);

/**
 * One fixed colour per tool, so the same tool always reads the same colour
 * at a glance — a hash would look "random enough" but could coincidentally
 * collide two tools onto near-identical hues.
 *
 * Stored as bare HSL components so one entry can serve the text, the fill
 * and the border at different alphas (see `toolBadgeStyle`).
 */
const TOOL_COLORS: Record<string, string> = {
  cleaning: "142 45% 55%",
  life_style: "95 40% 55%",
  image_to_video: "265 55% 65%",
  text_to_image: "205 65% 60%",
  text_to_sketch: "35 65% 58%",
  sketch_to_image: "175 50% 50%",
  image_to_text: "225 55% 65%",
  image_to_sketch: "350 55% 62%",
  marketing_kit: "20 70% 58%",
  chat_to_edit: "285 50% 62%",
  product_background: "330 45% 60%",
  // Image Cleaning's own cards, in hues no other tool is near.
  shank_retouch: "190 55% 48%",
  views_generator: "60 55% 42%",
  jewellery_swap: "305 45% 58%",
};

const FALLBACK_TOOL_COLOR = "0 0% 60%";

/**
 * The inline style for a tool's badge, wherever one is drawn.
 *
 * Lives here rather than beside the History grid because it is not the
 * grid's: the badge appears on a tile and again in the lightbox that tile
 * opens, and those are two components in two files. With the colour defined
 * in only one of them the other fell back to the theme's default text
 * colour, so the same run was a blue chip in the grid and an unstyled one a
 * click later.
 *
 * Deliberately inline rather than Tailwind classes: the hue is data, and a
 * class per tool would have to be enumerated somewhere the compiler can see
 * it — which is how a new tool would silently get no colour at all.
 */
export function toolBadgeStyle(tool: string) {
  const hsl = TOOL_COLORS[tool] || FALLBACK_TOOL_COLOR;
  return {
    color: `hsl(${hsl})`,
    background: `hsl(${hsl} / 0.14)`,
    border: `1px solid hsl(${hsl} / 0.28)`,
  };
}

/**
 * Where a tool's *workspace* lives — distinct from `href`, which for Image
 * Cleaning points at its mode picker rather than a page that can open a
 * conversation. A tool missing here has no resumable workspace yet.
 */
export const TOOL_WORKSPACE_PATHS: Record<string, string> = {
  cleaning: "/cleaning/default",
  chat_to_edit: "/chat-to-edit",
  text_to_image: "/text-to-image",
  text_to_sketch: "/text-to-sketch",
  sketch_to_image: "/sketch-to-image",
  image_to_sketch: "/image-to-sketch",
  life_style: "/life-style",
  image_to_text: "/image-to-text",
  image_to_video: "/image-to-video",
  // Marketing Kit's landing page, not one of its three surfaces: which of
  // them a run belongs to is recorded on the kit, not on the conversation,
  // so the picker is the honest place to send someone back to.
  marketing_kit: "/marketing-kit",
  product_background: "/chat-to-edit",
};

/**
 * Which workspace reopens this run, or undefined if that tool has none yet.
 *
 * `modelLabel` matters for `cleaning`: Default and New Cleaning/High-Res
 * Image Generation record under the same `tool: "cleaning"` bucket but run on
 * disjoint model lists (Default's Gemini models vs. New Cleaning's GPT ones
 * via OpenRouter), and each only offers its own list in its model picker.
 * Reopening a GPT-made run in Default left it stuck showing Gemini options
 * with no way back to the model it was actually made on — so a GPT label
 * routes back to New Cleaning instead.
 */
export function workspacePathFor(tool: string, modelLabel?: string | null, mode?: string | null) {
  // Views Generator, Jewellery Swap and Shank Retouch are cards on Image Cleaning with pages of their own.
  if (tool === "cleaning" && mode === "product_views") return "/cleaning/views";
  if (tool === "cleaning" && mode === "replacement") return "/cleaning/replace";
  if (tool === "cleaning" && mode === "shank") return "/cleaning/shank";
  // Marketing Kit's picture tools each reopen a thread on their own page —
  // the hub at /marketing-kit has no chat to open it in.
  if (tool === "marketing_kit" && mode === "campaign") return "/marketing-kit/campaign";
  if (tool === "marketing_kit" && mode === "festive") return "/marketing-kit/festive";
  if (tool === "marketing_kit" && mode === "charms") return "/marketing-kit/charms";
  if (tool === "marketing_kit" && mode === "on_model") return "/marketing-kit/on-model";
  if (tool === "cleaning" && modelLabel && NEW_CLEANING_MODEL_LABELS.has(modelLabel)) {
    return "/cleaning/new";
  }
  // These models reopen on the Cleaning page (/cleaning/studio) — the only one that offers them.
  if (tool === "cleaning" && modelLabel && TESTING_CLEANING_MODEL_LABELS.has(modelLabel)) {
    return "/cleaning/studio";
  }
  return TOOL_WORKSPACE_PATHS[tool];
}

/** The link that reopens one conversation, or null if that tool can't. */
export function conversationHref(
  tool: string,
  conversationId?: string | null,
  modelLabel?: string | null,
  /** The run's sub-mode, for a tool that gives one its own page. */
  mode?: string | null
) {
  const path = workspacePathFor(tool, modelLabel, mode);
  return path && conversationId ? `${path}?conversationId=${conversationId}` : null;
}

/**
 * Announced on the dashboard but not built. No permission and no nav pill:
 * granting one would reveal a pill that leads nowhere. Once built, an entry
 * moves up to TOOLS with its `href` and `permission`.
 */
export const UPCOMING_TOOLS: Tool[] = [];
