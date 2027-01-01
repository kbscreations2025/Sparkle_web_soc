import type { MarketingKitKind, MarketingKitSummary, QueuedJob } from "./api";
import { conversationHref } from "./nav";

/**
 * How a saved kit is named and where it reopens.
 *
 * Both the Marketing Kit landing page and the History page list kits, and
 * each had its own copy of these maps — which is how a fourth kind would
 * have ended up reachable from one list and not the other.
 */
const KIT_SURFACE: Record<MarketingKitKind, string> = {
  brand_story: "/marketing-kit/brand-story",
  // Retired: Affinity kits were moved to Collection Story, which holds the
  // same deck. Anything still tagged Affinity opens there too.
  affinity: "/marketing-kit/collection-story",
  campaign: "/marketing-kit/campaign",
  collection_story: "/marketing-kit/collection-story",
  festive: "/marketing-kit/festive",
  presentation: "/marketing-kit/presentation",
  charms: "/marketing-kit/charms",
  on_model: "/marketing-kit/on-model",
};

export const KIT_LABEL: Record<MarketingKitKind, string> = {
  brand_story: "Brand Story",
  affinity: "Collection Story",
  campaign: "Campaign Kit",
  collection_story: "Collection Story",
  festive: "Poster",
  presentation: "Presentation",
  charms: "Charm Shots",
  on_model: "Styled on Model",
};

/** The one-word form for a small tile's badge — the full name is on hover. */
export const KIT_SHORT_LABEL: Record<MarketingKitKind, string> = {
  brand_story: "Brand",
  affinity: "Set",
  campaign: "Kit",
  collection_story: "Set",
  festive: "Poster",
  presentation: "Deck",
  charms: "Charms",
  on_model: "Model",
};

/** The link that reopens one kit. */
export function kitHref(kit: Pick<MarketingKitSummary, "id" | "kind">) {
  return `${KIT_SURFACE[kit.kind]}?kitId=${kit.id}`;
}

/** A Marketing Kit job's type → the kind of kit it makes. */
const KIT_KIND_BY_JOB_TYPE: Record<string, MarketingKitKind> = {
  "marketingKit.brandStory": "brand_story",
  "marketingKit.affinity": "affinity",
  "marketingKit.campaign": "campaign",
  "marketingKit.collectionStory": "collection_story",
  "marketingKit.festive": "festive",
  "marketingKit.charms": "charms",
  "marketingKit.onModel": "on_model",
  "marketingKit.presentation": "presentation",
  "marketingKit.presentationEdit": "presentation",
  "marketingKit.presentationRedesign": "presentation",
};

/**
 * Image kits that reopen in their page's chat — where a shot is retouched by
 * typing — rather than in a kit view. Their pages have no kit view at all.
 */
const OPENS_IN_CHAT = new Set<MarketingKitKind>(["charms", "on_model"]);

/**
 * Where a run in the queue opens: its own results.
 *
 * Marketing Kit is several pages under one tool, and most reopen a result by
 * its saved kit (`?kitId=`), not by conversation — a conversation link lands on
 * the kit picker, which shows nothing of the run. Until the kit exists (still
 * running, or it failed) it falls back to the conversation link.
 *
 * Charm Shots and Styled on Model always take the conversation link, to
 * their own page's chat. Their jobs carry their page as `mode`; one queued
 * before that was added falls back to its kind, which names the same page.
 */
export function jobHref(job: QueuedJob) {
  const kind = KIT_KIND_BY_JOB_TYPE[job.type];
  const inChat = Boolean(kind && OPENS_IN_CHAT.has(kind));
  if (kind && job.result?.kitId && !inChat) return kitHref({ id: job.result.kitId, kind });
  const mode = job.request?.mode ?? (inChat ? kind : undefined);
  return conversationHref(job.tool, job.result?.conversationId || job.request?.conversationId, job.request?.modelLabel, mode);
}

/**
 * One fixed hue per kind of kit, so Brand Story, Affinity, Campaign Kit and
 * the rest read apart at a glance in the Kits grid — the same idea, and the
 * same badge shape, as the results grid's per-tool colours.
 */
const KIT_COLORS: Record<string, string> = {
  brand_story: "20 70% 58%",
  affinity: "205 65% 55%",
  collection_story: "265 50% 62%",
  campaign: "150 45% 45%",
  festive: "40 85% 50%",
  presentation: "330 55% 55%",
  charms: "185 50% 48%",
  on_model: "350 60% 58%",
};

export function kitBadgeStyle(kind: string) {
  const hsl = KIT_COLORS[kind] || "20 70% 58%";
  return { color: `hsl(${hsl})`, background: `hsl(${hsl} / 0.14)`, border: `1px solid hsl(${hsl} / 0.28)` };
}

/**
 * The line under a kit's title — what kind it is, and how much is in it.
 *
 * Brand Story deliberately carries no count: it is one narrative about one
 * piece, so "1 photo" would be noise rather than information.
 */
export function describeKit(kit: Pick<MarketingKitSummary, "kind" | "pieceCount">) {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  if (kit.kind === "affinity" || kit.kind === "collection_story") {
    return `${KIT_LABEL[kit.kind]} · ${plural(kit.pieceCount, "piece")}`;
  }
  if (kit.kind === "campaign") return `Campaign Kit · ${plural(kit.pieceCount, "shot")}`;
  if (kit.kind === "festive") return `Poster · ${plural(kit.pieceCount, "poster")}`;
  if (kit.kind === "charms") return `Charm Shots · ${plural(kit.pieceCount, "image")}`;
  if (kit.kind === "on_model") return `Styled on Model · ${plural(kit.pieceCount, "image")}`;
  if (kit.kind === "presentation") return `Presentation · ${plural(kit.pieceCount, "slide")}`;
  return "Brand Story";
}
