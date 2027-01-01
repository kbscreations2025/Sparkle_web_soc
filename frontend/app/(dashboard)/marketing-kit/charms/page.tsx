"use client";

import { Suspense, useCallback, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { GenerationResults } from "@/components/studio/GenerationResults";
import { ImageCountSelector } from "@/components/studio/ImageCountSelector";
import { InlineModelSelect } from "@/components/studio/InlineModelSelect";
import { AspectChips } from "@/components/studio/AspectChips";
import { OptionChips } from "@/components/studio/OptionChips";
import { PromptCard, StarterIdeas } from "@/components/studio/PromptCard";
import { ErrorBanner, OpeningRun, RunButton } from "@/components/studio/ToolChrome";
import { UploadZone } from "@/components/studio/UploadZone";
import { ImagePreviewLayer } from "@/components/studio/ImagePreviewLayer";
import { ToolAccessNotice } from "@/components/studio/ToolAccessNotice";
import { charmStory, refineCharmStory, IMAGE_EDIT_MODELS, DEFAULT_IMAGE_EDIT_MODEL } from "@/lib/api";
import { CAMPAIGN_ASPECTS } from "@/lib/campaignOptions";
import { CHARM_COUNT_OPTIONS, CHARM_METALS, MAX_CHARMS } from "@/lib/charmStory";
import { makeThumbnail } from "@/lib/image";
import { useKitOpensInChat } from "@/lib/useKitOpensInChat";
import { useUploadList } from "@/lib/uploads";
import { useGenerationWorkspace, type RefineRequest } from "@/lib/useGenerationWorkspace";
import { useAuth } from "@/lib/auth-context";
import { useModelPicker } from "@/lib/useModelPicker";
import { can } from "@/lib/permissions";

const PERMISSION = "tool.marketing_kit.run";

const HINTS = ["Bunch the charms closer together", "More natural, softer daylight", "Less polished, more candid", "Move the camera closer"];

/** Ideas that fill the description box with one click — a starting point, not a list to choose from. */
const BRIEF_IDEAS = [
  "On a sunlit beach towel with a few seashells, soft peach light",
  "Draped over an open vintage book, warm candlelight",
  "On a marble bathroom shelf beside a perfume bottle, soft morning light",
  "Hanging from a pink peony stem, pastel blush gradient",
];

/**
 * Charm Shots: separate charm photos threaded together onto ONE chain and
 * photographed in a different aesthetic scene per image — held in a hand,
 * pooled in open palms, draped on stone, laid on silk… The person picks how
 * many images; a written description sets the scene instead. Each image can
 * then be retouched by asking, like Poster.
 *
 * A finished run always reopens here, in the chat — there is no kit view; a
 * `?kitId=` link is turned into this run's chat (see useKitOpensInChat).
 */
export default function CharmShotsPage() {
  return (
    <Suspense fallback={<OpeningRun label="Opening…" hint="" />}>
      <CharmShotsWorkspace />
    </Suspense>
  );
}

function CharmShotsWorkspace() {
  const { user } = useAuth();
  const kitLink = useKitOpensInChat("/marketing-kit/charms");

  const photos = useUploadList({
    max: MAX_CHARMS,
    tooMany: `Up to ${MAX_CHARMS} charms at a time — the extra ones were left out.`,
  });
  const charms = photos.items;
  const [metal, setMetal] = useState<string>("match");
  const [description, setDescription] = useState("");
  const [aspect, setAspect] = useState<string>("portrait");
  const [count, setCount] = useState(4);
  const picker = useModelPicker(IMAGE_EDIT_MODELS, DEFAULT_IMAGE_EDIT_MODEL);
  const { value: model, quality } = picker;

  const onRefine = useCallback((body: RefineRequest) => refineCharmStory({ ...body, model, quality }), [model, quality]);

  const workspace = useGenerationWorkspace({
    tool: "marketing_kit",
    resumeLabel: "Make charm shots",
    onRefine,
  });

  if (!can(user, PERMISSION)) {
    return <ToolAccessNotice tool="Marketing Kit" />;
  }

  const addCharms = (files: File[]) => photos.add(files, workspace.setError);

  const brief = description.trim();
  const ready = charms.length > 0;

  async function handleGenerate() {
    if (!ready) return;
    const preview = await makeThumbnail(charms[0].dataUrl);

    workspace.generate(
      () =>
        charmStory({
          charmImages: charms.map((charm) => charm.dataUrl),
          metal,
          description: brief,
          aspect,
          count,
          model,
          quality,
          preview,
        }),
      {
        count,
        prompt: `Charm Shots — ${charms.length} charm${charms.length > 1 ? "s" : ""} on one chain${brief ? ` — ${brief}` : ""}`,
        images: charms.map((charm) => charm.dataUrl),
      }
    );
  }

  // A `?kitId=` link, while its run's chat is being looked up.
  if (kitLink.resolving) {
    return <OpeningRun label="Opening your charm shots…" hint="Loading the photos and every change made to them" />;
  }

  if (workspace.status !== "idle") {
    return (
      <GenerationResults
        workspace={workspace}
        picker={picker}
        hints={HINTS}
        busyLabel={`Styling ${count > 1 ? `${count} charm shots` : "your charm shot"}…`}
        resetLabel="New charm shots"
        downloadName="charm-shot.png"
      />
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <ErrorBanner
        message={workspace.error || (kitLink.failed ? "That run couldn't be reopened — its images weren't saved. Make new charm shots below." : "")}
      />

      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
        <div className="grid w-full items-start gap-6 lg:grid-cols-[60fr_40fr] lg:gap-8">
          {/* The charms lead the wide column — they're the one thing every run needs —
              with how they're shown underneath; the scene and the button sit on the right. */}
          <div className="space-y-5">
            <section className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-cream">
                The charms{" "}
                <span className="font-normal normal-case tracking-normal text-faint">
                  — {charms.length === 1 ? "1 charm" : `${charms.length} charms`} · add as many as you like
                </span>
              </h2>
              {charms.length === 0 ? (
                <UploadZone items={[]} onAdd={addCharms} onRemove={() => {}} />
              ) : (
                // Once there are charms, the + tile leads one row and the charms follow it, wrapping.
                <div className="flex flex-wrap items-start gap-2">
                  <UploadZone items={[]} onAdd={addCharms} onRemove={() => {}} compact />
                  {charms.map((charm) => (
                    <div key={charm.id} className="relative h-16 w-16 shrink-0 rounded-lg border border-white/[0.10] bg-white p-1">
                      <button
                        type="button"
                        onClick={() => photos.open(charm)}
                        title={charm.name}
                        className="block h-full w-full"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={charm.dataUrl} alt={charm.name} className="h-full w-full object-contain" />
                      </button>
                      <button
                        type="button"
                        aria-label="Remove charm"
                        onClick={() => photos.remove(charm.id)}
                        className="absolute right-0.5 top-0.5 rounded-full bg-black/50 p-0.5 text-white/70 hover:text-white"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <OptionChips label="Chain metal" options={CHARM_METALS} value={metal} onChange={setMetal} />

            <AspectChips options={CAMPAIGN_ASPECTS} value={aspect} onChange={setAspect} />
          </div>

          <div className="space-y-5 lg:sticky lg:top-0">
            <div className="space-y-2">
              <PromptCard
                label={<>Describe the scene <span className="font-normal normal-case text-faint">(optional)</span></>}
                value={description}
                onChange={setDescription}
                placeholder="e.g. on a sunlit beach towel with seashells, soft peach light — leave empty for our curated scenes"
                onPasteImage={(file) => addCharms([file])}
                footerStart={<ImageCountSelector count={count} onChange={setCount} options={CHARM_COUNT_OPTIONS} />}
                footerEnd={<InlineModelSelect {...picker} />}
              />
              {!brief && <StarterIdeas ideas={BRIEF_IDEAS} onPick={setDescription} />}
            </div>

            <RunButton onClick={handleGenerate} disabled={!ready} icon={<Sparkles size={14} />}>
              {charms.length === 0 ? "Add your charms" : `Make ${count} image${count > 1 ? "s" : ""}`}
            </RunButton>
          </div>
        </div>
      </div>

      <ImagePreviewLayer {...photos.preview} />
    </div>
  );
}
