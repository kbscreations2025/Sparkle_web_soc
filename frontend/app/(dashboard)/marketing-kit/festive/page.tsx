"use client";

import { Suspense, useCallback, useState } from "react";
import { CalendarHeart } from "lucide-react";
import { CampaignKitDeck, useReopenedCampaignKit } from "@/components/studio/CampaignKitDeck";
import { GenerationResults } from "@/components/studio/GenerationResults";
import { ImageCountSelector } from "@/components/studio/ImageCountSelector";
import { InlineModelSelect } from "@/components/studio/InlineModelSelect";
import { AspectChips } from "@/components/studio/AspectChips";
import { OptionChips } from "@/components/studio/OptionChips";
import { PromptCard } from "@/components/studio/PromptCard";
import { ErrorBanner, OpeningRun, RunButton } from "@/components/studio/ToolChrome";
import { UploadZone } from "@/components/studio/UploadZone";
import { ImagePreviewLayer } from "@/components/studio/ImagePreviewLayer";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import { festivePoster, refineFestivePoster, IMAGE_EDIT_MODELS, DEFAULT_IMAGE_EDIT_MODEL } from "@/lib/api";
import { CAMPAIGN_ASPECTS } from "@/lib/campaignOptions";
import { EVENT_COPY, FESTIVE_COUNT_OPTIONS, FESTIVE_EVENT_OPTIONS, MAX_FESTIVE_PIECES } from "@/lib/festiveEvents";
import { PosterTextCard, type PosterText } from "@/components/studio/PosterTextCard";
import { makeThumbnail } from "@/lib/image";
import { useUploadList } from "@/lib/uploads";
import { useGenerationWorkspace, type RefineRequest } from "@/lib/useGenerationWorkspace";
import { useAuth } from "@/lib/auth-context";
import { useModelPicker } from "@/lib/useModelPicker";
import { can } from "@/lib/permissions";

const PERMISSION = "tool.marketing_kit.run";

const HINTS = ["Make it warmer and more golden", "Add more space for a greeting", "Fewer props, cleaner", "Richer, darker backdrop"];

/**
 * Festive Poster: up to six pieces together in one campaign image styled for
 * a calendar moment — Mother's Day, Christmas, Diwali — with no text in it,
 * so the brand adds its own greeting.
 *
 * The shared generate-then-refine workspace, like Campaign Kit: variations
 * arrive as they land and any one can be retouched by asking.
 */
export default function FestivePosterPage() {
  // `useSearchParams` suspends, and a kit link arrives as `?kitId=`.
  return (
    <Suspense fallback={<OpeningRun label="Opening…" hint="" />}>
      <FestivePosterWorkspace />
    </Suspense>
  );
}

function FestivePosterWorkspace() {
  const { user } = useAuth();

  /** A saved set of posters reopened from the rail or History, rather than a new run. */
  const { kit: openKit, loading: openingKit } = useReopenedCampaignKit();

  const photos = useUploadList({
    max: MAX_FESTIVE_PIECES,
    tooMany: `A poster holds up to ${MAX_FESTIVE_PIECES} pieces — the extra ones were left out.`,
  });
  const jewelry = photos.items;
  /** "" is no event picked: a plain poster of the collection. */
  const [event, setEvent] = useState<string>("");
  const [customEvent, setCustomEvent] = useState("");
  const [description, setDescription] = useState("");
  const [aspect, setAspect] = useState<string>(CAMPAIGN_ASPECTS[0].id);
  const [count, setCount] = useState(1);
  const [posterText, setPosterText] = useState<PosterText>({
    enabled: true,
    headline: "",
    subtitle: "",
    tagline: "",
    font: "classic_serif",
    placement: "center",
  });
  const picker = useModelPicker(IMAGE_EDIT_MODELS, DEFAULT_IMAGE_EDIT_MODEL);
  const { value: model, quality } = picker;

  const onRefine = useCallback((body: RefineRequest) => refineFestivePoster({ ...body, model, quality }), [model, quality]);

  const workspace = useGenerationWorkspace({
    tool: "marketing_kit",
    resumeLabel: "Make a poster",
    onRefine,
  });

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Marketing Kit" />;
  }

  const addJewelry = (files: File[]) => photos.add(files, workspace.setError);

  const isCustom = event === "custom";
  // No chip picked is the backend's own "collection" look — the pieces, no occasion.
  const sentEvent = event || "collection";
  const eventName = isCustom
    ? customEvent.trim()
    : (FESTIVE_EVENT_OPTIONS.find((option) => option.id === event)?.label ?? "Collection");
  const ready = jewelry.length > 0 && Boolean(eventName);
  // The event's own copy fills any line left empty — the user only types to change it.
  const suggestedCopy = EVENT_COPY[sentEvent] ?? { headline: `${eventName || "Festive"} Collection`, tagline: "" };

  async function handleGenerate() {
    if (!ready) return;
    const preview = await makeThumbnail(jewelry[0].dataUrl);

    workspace.generate(
      () =>
        festivePoster({
          jewelryImages: jewelry.map((item) => item.dataUrl),
          ...(isCustom ? { customEvent: customEvent.trim() } : { event: sentEvent }),
          description,
          ...(posterText.enabled
            ? {
                text: {
                  // Empty lines are written by the AI for this event.
                  headline: posterText.headline.trim(),
                  subtitle: posterText.subtitle.trim(),
                  tagline: posterText.tagline.trim(),
                  font: posterText.font,
                  placement: posterText.placement,
                },
              }
            : {}),
          aspect,
          count,
          model,
          quality,
          preview,
        }),
      {
        count,
        prompt: `${eventName} poster${description.trim() ? ` — ${description.trim()}` : ""}`,
        images: jewelry.map((item) => item.dataUrl),
      }
    );
  }

  if (openingKit) return <OpeningRun label="Opening your posters…" hint="Loading the posters and their captions" />;

  // A reopened kit wins over the builder: arriving with ?kitId= means looking
  // at what was made, not starting something new.
  if (openKit) {
    return (
      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
        <CampaignKitDeck kit={openKit} noun="poster" />
      </div>
    );
  }

  if (workspace.status !== "idle") {
    return (
      <GenerationResults
        workspace={workspace}
        picker={picker}
        hints={HINTS}
        busyLabel={`Styling ${count > 1 ? `${count} posters` : "your poster"}…`}
        resetLabel="New poster"
        downloadName="festive-poster.png"
      />
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <ErrorBanner message={workspace.error} />

      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
        {/* Same split as Campaign Kit: what you choose from on the left, what
            you hand over — the pieces, the shape, the note — on the right. */}
        <div className="grid w-full items-start gap-6 lg:grid-cols-[65fr_35fr] lg:gap-8">
          <div className="space-y-5">
            {/* Optional: a second click clears the pick, back to a plain collection poster. */}
            <OptionChips
              label={<>Event <span className="font-normal normal-case text-faint">(optional)</span></>}
              options={FESTIVE_EVENT_OPTIONS}
              value={event}
              onChange={(id) => setEvent(id === event ? "" : id)}
            />
            {!event && (
              <p className="-mt-3 text-[11px] text-faint">
                No event picked — you&apos;ll get a clean poster of the collection itself.
              </p>
            )}
            {isCustom && (
              <input
                value={customEvent}
                onChange={(e) => setCustomEvent(e.target.value)}
                maxLength={200}
                autoFocus
                placeholder="e.g. Teachers' Day, Onam, our store anniversary…"
                className="w-full rounded-lg border border-white/[0.10] bg-white/[0.03] px-3 py-2 text-[12px] text-cream placeholder:text-faint focus:border-gold/40 focus:outline-none"
              />
            )}
            <PosterTextCard value={posterText} onChange={setPosterText} suggested={suggestedCopy} />
            <p className="text-[11px] leading-relaxed text-faint">
              The event sets the colours, props and light. Your pieces stay exactly as photographed.
            </p>
          </div>

          <div className="space-y-5 lg:sticky lg:top-0">
            <section className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">
                The jewellery{" "}
                <span className="font-normal normal-case tracking-normal text-faint">
                  — {jewelry.length}/{MAX_FESTIVE_PIECES}
                </span>
              </h2>
              <UploadZone items={jewelry} onAdd={addJewelry} onRemove={photos.remove} onPreview={photos.open} compact />
            </section>

            <AspectChips options={CAMPAIGN_ASPECTS} value={aspect} onChange={setAspect} />

            <PromptCard
              label="Anything else"
              value={description}
              onChange={setDescription}
              placeholder="Optional — e.g. more gold tones, a marble surface"
              onPasteImage={(file) => addJewelry([file])}
              footerStart={<ImageCountSelector count={count} onChange={setCount} options={FESTIVE_COUNT_OPTIONS} />}
              footerEnd={<InlineModelSelect {...picker} />}
            />

            <RunButton onClick={handleGenerate} disabled={!ready} icon={<CalendarHeart size={14} />}>
              {jewelry.length === 0
                ? "Add your jewellery"
                : !eventName
                  ? "Name your event"
                  : `Make the ${eventName} poster${count > 1 ? ` · ${count} images` : ""}`}
            </RunButton>
          </div>
        </div>
      </div>

      <ImagePreviewLayer {...photos.preview} />
    </div>
  );
}
